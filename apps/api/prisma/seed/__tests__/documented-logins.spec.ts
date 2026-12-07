import { readFileSync } from "node:fs";
import path from "node:path";

import { allSeedAccounts, type SeedAccount } from "@workspace/demo-accounts";
import { describe, expect, it } from "vitest";

// P-04: every fixed demo login the docs print must be a login the seed creates, with the same password, so the
// docs and `@workspace/demo-accounts` (the seed's only source of fixed logins) cannot drift apart.

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../..");

/** The files that print the fixed demo logins (the enterprise scenario's own accounts are not fixed logins). */
const DOCUMENTED_LOGIN_FILES: readonly string[] = ["README.md", "docs/technical/getting-started.md", "docs/technical/database.md"];

/** A login printed as `` `email` | `password` `` (a table row) or `` `email` / `password` `` (prose). */
const PRINTED_LOGIN = /`(?<email>[a-z0-9.]+@(?:example\.com|[a-z-]+\.demo))`\s*[|/]\s*`(?<password>[^`]+)`/gu;

/** One login as printed in a document: where, and the pair. */
interface PrintedLogin {
	readonly file: string;
	readonly email: string;
	readonly password: string;
}

function printedLogins(): PrintedLogin[] {
	return DOCUMENTED_LOGIN_FILES.flatMap((file) =>
		[...readFileSync(path.join(REPO_ROOT, file), "utf8").matchAll(PRINTED_LOGIN)].map((match) => ({
			file,
			email: match.groups?.email ?? "",
			password: match.groups?.password ?? "",
		})),
	);
}

describe("documented demo logins", () => {
	const accounts: ReadonlyMap<string, SeedAccount> = new Map(allSeedAccounts().map((account) => [account.email, account]));
	const logins = printedLogins();

	it("finds the logins the docs print", () => {
		expect(logins.length).toBeGreaterThan(0);
	});

	it("prints only logins the seed creates, with the seeded password", () => {
		const wrong = logins.filter((login) => accounts.get(login.email)?.password !== login.password).map((login) => `${login.file}: ${login.email}`);
		expect(wrong).toStrictEqual([]);
	});
});
