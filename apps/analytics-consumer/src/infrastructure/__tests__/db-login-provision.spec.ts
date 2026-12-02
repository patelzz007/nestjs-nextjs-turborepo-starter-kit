// Provisioning the consumer's database login, against a fake connection that answers as Postgres would: the group
// role must exist; a superuser or the admin's own role is never reused; a new login is created and an existing one
// updated, each made a member of the group inside one transaction; a failed statement rolls the whole change back.
// (db-login.e2e-spec.ts proves the same against a real database.)
import { describe, expect, it } from "vitest";

import { ANALYTICS_CONSUMER_GROUP_ROLE, ConsumerLoginProvisioningError, provisionConsumerLogin, type SqlStatementRunner } from "../db-login";

const LOGIN = { roleName: "analytics_consumer_app", password: "a-long-enough-password" };

/** The login's role as the database knows it (pg_roles answers it as `rolsuper` / `is_current_user`). */
interface ExistingRole {
	readonly superuser: boolean;
	readonly currentUser: boolean;
}

/** How the fake database answers: whether the group exists, and the login's role row if it exists. */
interface DatabaseState {
	readonly groupExists: boolean;
	readonly existingRole: ExistingRole | null;
	/** A statement that fails when run (to prove the rollback). */
	readonly failingStatement?: RegExp;
}

/** A fake connection: answers the provisioning queries from `state` and records every statement it ran. */
class FakeDatabase implements SqlStatementRunner {
	public readonly statements: string[] = [];

	public constructor(private readonly _state: DatabaseState) {}

	public query(text: string, values: readonly string[] = []): Promise<{ readonly rows: readonly object[]; readonly rowCount: number | null }> {
		this.statements.push(text);
		if (this._state.failingStatement?.test(text) === true) {
			return Promise.reject(new Error("permission denied"));
		}
		if (text.startsWith("SELECT 1 FROM pg_roles")) {
			return Promise.resolve({ rows: this._state.groupExists ? [{ "?column?": 1 }] : [], rowCount: this._state.groupExists ? 1 : 0 });
		}
		if (text.startsWith("SELECT rolsuper")) {
			const role = this._state.existingRole;
			const rows = role === null ? [] : [{ rolsuper: role.superuser, is_current_user: role.currentUser }];
			return Promise.resolve({ rows, rowCount: rows.length });
		}
		if (text.startsWith("SELECT format(")) {
			// format() fills the template server-side; the fake fills it in place so the next statement reads as run.
			const template = /format\('(?<template>[^']*)'/u.exec(text)?.groups?.template ?? "";
			let index = 0;
			const sql = template.replace(/%[IL]/gu, (): string => {
				const value = values.at(index) ?? "";
				index += 1;
				return value;
			});
			return Promise.resolve({ rows: [{ sql }], rowCount: 1 });
		}
		return Promise.resolve({ rows: [], rowCount: null });
	}
}

describe("provisionConsumerLogin", () => {
	it("creates a new login and makes it a member of the group, in one transaction", async () => {
		const database = new FakeDatabase({ groupExists: true, existingRole: null });

		await expect(provisionConsumerLogin(database, LOGIN)).resolves.toBe("created");

		expect(database.statements).toContain("BEGIN");
		expect(database.statements.some((statement: string): boolean => statement.startsWith(`CREATE ROLE ${LOGIN.roleName} LOGIN NOSUPERUSER`))).toBe(true);
		expect(database.statements).toContain(`GRANT ${ANALYTICS_CONSUMER_GROUP_ROLE} TO ${LOGIN.roleName}`);
		expect(database.statements.at(-1)).toBe("COMMIT");
	});

	it("updates an existing login's password and attributes", async () => {
		const database = new FakeDatabase({ groupExists: true, existingRole: { superuser: false, currentUser: false } });

		await expect(provisionConsumerLogin(database, LOGIN)).resolves.toBe("updated");

		expect(database.statements.some((statement: string): boolean => statement.startsWith(`ALTER ROLE ${LOGIN.roleName} WITH LOGIN`))).toBe(true);
	});

	it("refuses when the group role does not exist yet", async () => {
		const database = new FakeDatabase({ groupExists: false, existingRole: null });

		await expect(provisionConsumerLogin(database, LOGIN)).rejects.toThrow(`role ${ANALYTICS_CONSUMER_GROUP_ROLE} does not exist`);
		expect(database.statements).not.toContain("BEGIN");
	});

	it.each([
		["a superuser", { superuser: true, currentUser: false }],
		["the admin connection's own role", { superuser: false, currentUser: true }],
	])("refuses to reuse %s", async (_case: string, existingRole: ExistingRole): Promise<void> => {
		const database = new FakeDatabase({ groupExists: true, existingRole });

		await expect(provisionConsumerLogin(database, LOGIN)).rejects.toThrow(ConsumerLoginProvisioningError);
		expect(database.statements).not.toContain("BEGIN");
	});

	it("rolls the whole change back when a statement fails", async () => {
		const database = new FakeDatabase({ groupExists: true, existingRole: null, failingStatement: /^GRANT/u });

		await expect(provisionConsumerLogin(database, LOGIN)).rejects.toThrow("permission denied");

		expect(database.statements.at(-1)).toBe("ROLLBACK");
		expect(database.statements).not.toContain("COMMIT");
	});
});
