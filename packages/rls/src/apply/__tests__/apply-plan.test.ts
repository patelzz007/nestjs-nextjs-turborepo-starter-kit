import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
	assertPlanMatchesDisk,
	assertRlsHelperDependencies,
	assertRlsRoleDependencies,
	buildRlsApplyPlan,
	stripSqlComments,
	type RlsApplyLayout,
	type RlsPlanFile,
} from "../apply-plan";

const LAYOUT: RlsApplyLayout = { folder: "rls", order: ["rls/01-roles.sql", "rls/02-functions.sql"] };

function planFile(path: string, sql: string): RlsPlanFile {
	return { path, sql };
}

/** A fresh root with the given files under it (each test gets its own folder). */
function rootWith(files: Readonly<Record<string, string>>): string {
	const root = mkdtempSync(join(tmpdir(), "kit-rls-plan-"));
	for (const [path, sql] of Object.entries(files)) {
		mkdirSync(resolve(root, path, ".."), { recursive: true });
		writeFileSync(resolve(root, path), sql);
	}
	return root;
}

describe("stripSqlComments", () => {
	it("blanks line and block comments but keeps their newlines and the text's length", () => {
		const sql = "SELECT 1; -- app_owns()\n/* app_x()\n */ SELECT 2;";
		const stripped = stripSqlComments(sql);

		expect(stripped).toHaveLength(sql.length);
		expect(stripped).not.toContain("app_owns");
		expect(stripped).not.toContain("app_x");
		expect(stripped.split("\n")).toHaveLength(3);
		expect(stripped).toContain("SELECT 2;");
	});

	it("keeps single-quoted strings (with doubled quotes) and dollar-quoted bodies verbatim", () => {
		const sql = "SELECT 'it''s -- not a comment', $$ -- body $$, $fn$ /* kept */ $fn$;";

		expect(stripSqlComments(sql)).toBe(sql);
	});

	it("blanks a comment at the very end, and a block comment that never closes", () => {
		expect(stripSqlComments("SELECT 1; -- tail")).toBe("SELECT 1;        ");
		expect(stripSqlComments("SELECT 1; /* open\nstill")).toBe("SELECT 1;        \n     ");
	});

	it("keeps an unclosed string and an unclosed dollar body to the end", () => {
		expect(stripSqlComments("SELECT 'open -- x")).toBe("SELECT 'open -- x");
		expect(stripSqlComments("SELECT $$ open -- x")).toBe("SELECT $$ open -- x");
	});
});

describe("assertRlsHelperDependencies", () => {
	it("rejects a helper used before its defining file — the fresh-database bug — naming the later file", () => {
		const plan = [
			planFile("a.sql", "CREATE POLICY p ON t USING (app_owns(id));"),
			planFile("b.sql", "CREATE FUNCTION app_owns(id text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;"),
		];
		expect((): void => {
			assertRlsHelperDependencies(plan);
		}).toThrow(/a\.sql uses app_owns\(\) at line 1 before it is defined \(defined in: b\.sql\)/);
	});

	it("names no file when the helper is never defined", () => {
		expect((): void => {
			assertRlsHelperDependencies([planFile("a.sql", "SELECT app_missing();")]);
		}).toThrow(/defined in: no file of the apply order/);
	});

	it("accepts a helper defined first, and one a file defines and then calls itself", () => {
		const plan = [
			planFile("a.sql", "CREATE OR REPLACE FUNCTION public.app_owns(id text) RETURNS boolean LANGUAGE sql AS $$ SELECT app_owns(id) $$;"),
			planFile("b.sql", "CREATE POLICY p ON t USING (app_owns(id));"),
		];
		expect((): void => {
			assertRlsHelperDependencies(plan);
		}).not.toThrow();
	});

	it("allows the same file to define a helper twice, and rejects two files defining it", () => {
		const twice = "CREATE FUNCTION app_owns() RETURNS boolean AS $$ $$; CREATE OR REPLACE FUNCTION app_owns() RETURNS boolean AS $$ $$;";
		expect((): void => {
			assertRlsHelperDependencies([planFile("a.sql", twice)]);
		}).not.toThrow();
		expect((): void => {
			assertRlsHelperDependencies([planFile("a.sql", twice), planFile("b.sql", twice)]);
		}).toThrow(/b\.sql redefines app_owns\(\) — already defined in a\.sql/);
	});

	it("ignores helper mentions inside SQL comments", () => {
		expect((): void => {
			assertRlsHelperDependencies([planFile("notes.sql", "-- docs mention app_owns(id)\nCREATE TABLE t (id text);")]);
		}).not.toThrow();
	});
});

describe("assertRlsRoleDependencies", () => {
	it("rejects a role used before the file that creates it — the fresh-cluster bug", () => {
		const plan = [planFile("a.sql", "GRANT EXECUTE ON FUNCTION f() TO app_runtime;"), planFile("b.sql", "CREATE ROLE app_runtime NOLOGIN;")];
		expect((): void => {
			assertRlsRoleDependencies(plan);
		}).toThrow(/uses role app_runtime at line 1 before it is created/);
	});

	it("accepts a guarded CREATE ROLE whose existence check quotes the role name", () => {
		const plan = [
			planFile(
				"a.sql",
				"IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN\n  CREATE ROLE app_runtime NOLOGIN;\nEND IF;\nGRANT app_runtime TO CURRENT_USER;",
			),
			planFile("b.sql", "GRANT USAGE ON SCHEMA public TO app_runtime;"),
		];
		expect((): void => {
			assertRlsRoleDependencies(plan);
		}).not.toThrow();
	});

	it("allows one file to create a role twice, and rejects two files creating it", () => {
		const twice = "CREATE ROLE app_runtime NOLOGIN; CREATE ROLE app_runtime NOLOGIN;";
		expect((): void => {
			assertRlsRoleDependencies([planFile("a.sql", twice)]);
		}).not.toThrow();
		expect((): void => {
			assertRlsRoleDependencies([planFile("a.sql", "CREATE ROLE app_runtime NOLOGIN;"), planFile("b.sql", "CREATE ROLE app_runtime NOLOGIN;")]);
		}).toThrow(/b\.sql creates role app_runtime — already created in a\.sql/);
	});

	it("ignores role mentions in comments and inside longer identifiers", () => {
		const plan = [planFile("a.sql", "-- grants to app_runtime later\nCREATE TABLE app_runtime_log (id text);"), planFile("b.sql", "CREATE ROLE app_runtime NOLOGIN;")];
		expect((): void => {
			assertRlsRoleDependencies(plan);
		}).not.toThrow();
	});
});

describe("assertPlanMatchesDisk", () => {
	it("rejects a hand-written file in the folder that the generator does not write", () => {
		expect((): void => {
			assertPlanMatchesDisk(LAYOUT, [...LAYOUT.order, "rls/99-extra.sql"]);
		}).toThrow(/SQL files in rls that the generator does not write: rls\/99-extra\.sql/);
	});

	it("rejects order entries whose files are missing", () => {
		expect((): void => {
			assertPlanMatchesDisk(LAYOUT, ["rls/02-functions.sql"]);
		}).toThrow(/lists files that do not exist: rls\/01-roles\.sql/);
	});

	it("accepts an order that exactly matches the folder", () => {
		expect((): void => {
			assertPlanMatchesDisk(LAYOUT, LAYOUT.order);
		}).not.toThrow();
	});
});

describe("buildRlsApplyPlan", () => {
	it("returns the absolute paths in apply order once every check passes", () => {
		const root = rootWith({
			"rls/01-roles.sql": "CREATE ROLE app_runtime NOLOGIN;",
			"rls/02-functions.sql": "CREATE FUNCTION app_owns() RETURNS boolean AS $$ $$;\nGRANT EXECUTE ON FUNCTION app_owns() TO app_runtime;",
			"rls/notes.txt": "not SQL",
		});

		expect(buildRlsApplyPlan(root, LAYOUT)).toEqual([resolve(root, "rls/01-roles.sql"), resolve(root, "rls/02-functions.sql")]);
	});

	it("fails before reading anything when the folder does not exist", () => {
		expect((): string[] => buildRlsApplyPlan(rootWith({}), LAYOUT)).toThrow(/lists files that do not exist/);
	});

	it("fails on a helper or role used before it exists", () => {
		const helper = rootWith({ "rls/01-roles.sql": "SELECT app_owns();", "rls/02-functions.sql": "CREATE FUNCTION app_owns() RETURNS boolean AS $$ $$;" });
		const role = rootWith({ "rls/01-roles.sql": "GRANT USAGE ON SCHEMA public TO app_runtime;", "rls/02-functions.sql": "CREATE ROLE app_runtime NOLOGIN;" });

		expect((): string[] => buildRlsApplyPlan(helper, LAYOUT)).toThrow(/before it is defined/);
		expect((): string[] => buildRlsApplyPlan(role, LAYOUT)).toThrow(/before it is created/);
	});
});
