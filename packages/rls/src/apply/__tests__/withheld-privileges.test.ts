import { describe, expect, it } from "vitest";

import {
	buildWithheldPrivilegeRevocationSql,
	findHandWrittenRevokes,
	findUnknownWithheldPrivilegeTables,
	listWithheldPrivileges,
	WithheldPrivilegeDeclarationError,
	type WithheldPrivilegeRevocation,
} from "../withheld-privileges";

const REVOCATION: WithheldPrivilegeRevocation = { role: "app_runtime", source: "declarations.ts (WITHHELD)" };

describe("listWithheldPrivileges", () => {
	it("lists the declared tables alphabetically and skips an entry set to undefined", () => {
		expect(listWithheldPrivileges({ Zeta: ["DELETE"], Alpha: ["UPDATE", "DELETE"], Skipped: undefined })).toEqual([
			{ table: "Alpha", privileges: ["UPDATE", "DELETE"] },
			{ table: "Zeta", privileges: ["DELETE"] },
		]);
	});
});

describe("buildWithheldPrivilegeRevocationSql", () => {
	it("names its source, then revokes each table's privileges once from the role", () => {
		expect(buildWithheldPrivilegeRevocationSql([{ table: "AuditLog", privileges: ["UPDATE", "DELETE", "UPDATE"] }], REVOCATION)).toBe(
			'-- Generated from declarations.ts (WITHHELD)\nREVOKE UPDATE, DELETE ON TABLE public."AuditLog" FROM app_runtime;',
		);
	});

	it("refuses an unsafe role, an unsafe table, and a table without a privilege", () => {
		expect((): string => buildWithheldPrivilegeRevocationSql([], { ...REVOCATION, role: "app; DROP" })).toThrow(WithheldPrivilegeDeclarationError);
		expect((): string => buildWithheldPrivilegeRevocationSql([{ table: 'A"; --', privileges: ["DELETE"] }], REVOCATION)).toThrow("Unsafe table identifier");
		expect((): string => buildWithheldPrivilegeRevocationSql([{ table: "A", privileges: [] }], REVOCATION)).toThrow("No privilege declared for A");
	});
});

describe("findUnknownWithheldPrivilegeTables", () => {
	it("names the declared tables the schema does not have", () => {
		expect(
			findUnknownWithheldPrivilegeTables(
				[
					{ table: "Known", privileges: ["DELETE"] },
					{ table: "Gone", privileges: ["DELETE"] },
				],
				new Set(["Known"]),
			),
		).toEqual(["Gone"]);
	});
});

describe("findHandWrittenRevokes", () => {
	it("finds table-level REVOKEs from the role, not schema-wide ones or another role's", () => {
		const sql = [
			'REVOKE DELETE ON TABLE public."AuditLog" FROM app_runtime;',
			"  REVOKE UPDATE ON public.x FROM app_runtime ;",
			"REVOKE ALL ON ALL TABLES IN SCHEMA public FROM app_runtime;",
			'REVOKE DELETE ON TABLE public."AuditLog" FROM app_backup;',
		].join("\n");

		expect(findHandWrittenRevokes(sql, "app_runtime")).toEqual(['REVOKE DELETE ON TABLE public."AuditLog" FROM app_runtime;', "REVOKE UPDATE ON public.x FROM app_runtime ;"]);
	});
});
