import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, expectTypeOf, it } from "vitest";

import {
	DatabaseRoleSchema,
	SYSTEM_OPERATION_GROUPS,
	SYSTEM_OPERATIONS,
	SystemOperationSchema,
	isAllowlistedSystemOperation,
	parseSystemOperation,
	SystemOperationNotAllowlistedError,
	type SystemOperationScope,
	type TableName,
} from "../system-operation.registry";
import { SEED_TEST_FIXTURE_OPERATION } from "../seed-test-fixture.operation";

describe("SEED_TEST_FIXTURE_OPERATION", () => {
	it("names the allowlisted operation the two-tenant e2e fixture runs under", () => {
		expect(isAllowlistedSystemOperation(SEED_TEST_FIXTURE_OPERATION)).toBe(true);
	});
});

const API_ROOT: string = resolve(import.meta.dirname, "..", "..", "..");
const SOURCE_ROOT: string = join(API_ROOT, "src");
const REGISTRY_FILE: string = join(SOURCE_ROOT, "prisma", "system-operation.registry.ts");
/** The allowlist itself: naming an operation there is its definition, not a use. */
const NAMES_FILE: string = join(SOURCE_ROOT, "platform", "application", "system-operation-names.ts");

/** The per-context definition lists (A-11): naming an operation there is its definition, not a use. */
const DEFINITIONS_DIRECTORY: string = join(SOURCE_ROOT, "prisma", "system-operations");

/** Every non-test TypeScript file under `src/`, except the registry, its definition lists and the name list. */
function sourceFiles(directory: string): string[] {
	if (directory === DEFINITIONS_DIRECTORY) {
		return [];
	}
	return readdirSync(directory).flatMap((entry: string): string[] => {
		const path: string = join(directory, entry);
		if (statSync(path).isDirectory()) {
			return sourceFiles(path);
		}
		return path.endsWith(".ts") && !path.endsWith(".spec.ts") && path !== REGISTRY_FILE && path !== NAMES_FILE ? [path] : [];
	});
}

describe("system-operation registry", () => {
	it("defines every allowlisted name exactly once", () => {
		expect(Object.keys(SYSTEM_OPERATIONS).sort()).toEqual([...SystemOperationSchema.options].sort());
	});

	it("takes each definition from exactly one context's list (A-11): no name in two lists, none left out", () => {
		const namesPerList: readonly string[][] = Object.values(SYSTEM_OPERATION_GROUPS).map((group) => Object.keys(group));
		const allNames: readonly string[] = namesPerList.flat();
		expect(new Set(allNames).size).toBe(allNames.length);
		expect([...allNames].sort()).toEqual([...SystemOperationSchema.options].sort());
		expect(namesPerList.every((names) => names.length > 0)).toBe(true);
	});

	it("has no dead entries: every operation is used by application code", () => {
		const source: string = sourceFiles(SOURCE_ROOT)
			.map((path: string): string => readFileSync(path, "utf8"))
			.join("\n");
		const unused: string[] = SystemOperationSchema.options.filter((name: string): boolean => !source.includes(`"${name}"`));

		expect(unused).toEqual([]);
	});

	it("names one narrow purpose per operation (no catch-all names)", () => {
		const catchAll: readonly string[] = ["tenant.provision", "auth.pre_login", "queue.job", "scheduled.maintenance", "tenant.membership.invite"];

		for (const name of catchAll) {
			expect(isAllowlistedSystemOperation(name)).toBe(false);
		}
	});

	it("runs every operation as a role that the RLS bundle creates and grants", () => {
		const helpers: string = readFileSync(join(API_ROOT, "prisma", "rls", "01-roles.sql"), "utf8");
		const grants: string = readFileSync(join(API_ROOT, "prisma", "rls", "05-grants.sql"), "utf8");

		for (const role of DatabaseRoleSchema.options) {
			expect(helpers).toMatch(new RegExp(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS`));
			expect(grants).toContain(role);
		}
		for (const definition of Object.values(SYSTEM_OPERATIONS)) {
			expect(DatabaseRoleSchema.options).toContain(definition.role);
		}
	});

	it("parses allowlisted names and rejects everything else", () => {
		expect(parseSystemOperation("tenant.enumerate")).toBe("tenant.enumerate");
		expect(() => parseSystemOperation("arbitrary.bypass")).toThrow(SystemOperationNotAllowlistedError);
		expect(isAllowlistedSystemOperation("")).toBe(false);
	});

	it("gives the cross-tenant enumerator its read-only role", () => {
		expect(SYSTEM_OPERATIONS["tenant.enumerate"].role).toBe("app_enumerator");
	});

	it("scopes the platform's own plumbing to the tables it maintains", () => {
		expect(SYSTEM_OPERATIONS["outbox.publish"].scope).toEqual({ kind: "tables", tables: ["OutboxEvent"] });
		expect(SYSTEM_OPERATIONS["http.idempotency"].scope).toEqual({ kind: "tables", tables: ["PlatformResourceIdempotencyRecord"] });
		expect(SYSTEM_OPERATIONS["maintenance.authorization_change_sweep"].scope).toEqual({ kind: "tables", tables: ["User"] });
		expect(SYSTEM_OPERATIONS["tenant.enumerate"].scope).toEqual({ kind: "tables", tables: ["Tenant"] });
	});

	it("declares a non-empty table list for every operation except the one job that runs no SQL", () => {
		const empty: string[] = Object.entries(SYSTEM_OPERATIONS)
			.filter(([, definition]): boolean => definition.scope.tables.length === 0)
			.map(([name]): string => name);

		expect(empty).toEqual(["queue.storage.delete"]);
	});

	it("has no operation that can reach every table: each scope is a declared table list", () => {
		for (const [name, definition] of Object.entries(SYSTEM_OPERATIONS)) {
			expect({ name, kind: definition.scope.kind }).toEqual({ name, kind: "tables" });
		}
	});

	it("cannot express an every-table scope in the type", () => {
		expectTypeOf<SystemOperationScope["kind"]>().toEqualTypeOf<"tables">();
		expectTypeOf<SystemOperationScope["tables"]>().toEqualTypeOf<readonly TableName[]>();
		expectTypeOf<"NotAModel">().not.toExtend<TableName>();
	});
});
