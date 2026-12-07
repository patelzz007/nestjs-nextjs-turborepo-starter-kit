import { describe, expect, it } from "vitest";

import { buildWithheldPrivilegeRevocationSql, listWithheldPrivileges, type WithheldPrivilege } from "../../apply/withheld-privileges";
import { combineDeclarations, DuplicateDeclarationError } from "../declarations";

type Withheld = Readonly<Partial<Record<string, readonly WithheldPrivilege[]>>>;

/** A sample package's declaration beside the product's own. */
const SAMPLE_PACKAGE_WITHHELD: Withheld = { WebhookDelivery: ["UPDATE", "DELETE"] };
const APP_WITHHELD: Withheld = { AuditLog: ["UPDATE", "DELETE"], PaymentIntent: ["DELETE"] };

describe("combineDeclarations (packages plan R5)", () => {
	it("puts a package's entries beside the app's, and they reach the generated SQL", () => {
		const combined = combineDeclarations([
			{ source: "app", entries: APP_WITHHELD },
			{ source: "@kit/sample", entries: SAMPLE_PACKAGE_WITHHELD },
		]);

		expect(combined).toStrictEqual({ AuditLog: ["UPDATE", "DELETE"], PaymentIntent: ["DELETE"], WebhookDelivery: ["UPDATE", "DELETE"] });
		expect(buildWithheldPrivilegeRevocationSql(listWithheldPrivileges(combined), { role: "app_runtime", source: "test" })).toContain(
			'REVOKE UPDATE, DELETE ON TABLE public."WebhookDelivery" FROM app_runtime;',
		);
	});

	it("refuses a key two sources declare, naming both, so a package can never silently replace an app entry", () => {
		const combine = (): Withheld =>
			combineDeclarations([
				{ source: "app", entries: APP_WITHHELD },
				{ source: "@kit/sample", entries: { AuditLog: ["DELETE"] } },
			]);

		expect(combine).toThrow(DuplicateDeclarationError);
		expect(combine).toThrow("AuditLog is declared by both app and @kit/sample: one source owns each entry (packages plan R5)");
	});

	it("keeps an entry a source sets to undefined (the app's Partial maps allow it) and combines no sources to nothing", () => {
		expect(combineDeclarations<string, readonly string[]>([{ source: "app", entries: { A: undefined } }])).toStrictEqual({ A: undefined });
		expect(combineDeclarations([])).toStrictEqual({});
	});
});
