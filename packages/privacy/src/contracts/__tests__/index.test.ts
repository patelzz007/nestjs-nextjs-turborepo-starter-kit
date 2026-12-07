import { describe, expect, it } from "vitest";

import {
	ACCOUNT_ERASURE_REASON_MIN_LENGTH,
	AccountErasureResponseSchema,
	OwnAccountErasureResponseSchema,
	PersonalDataManifestSchema,
	PersonalDataSectionNameSchema,
	RequestAccountErasureBySupportSchema,
	RequestOwnAccountErasureSchema,
} from "../index";

const AT = 1_800_000_000_000;

describe("the account-erasure contracts", () => {
	it("take the person's password, and nothing else", () => {
		expect(RequestOwnAccountErasureSchema.safeParse({ password: "secret" }).success).toBe(true);
		expect(RequestOwnAccountErasureSchema.safeParse({ password: "" }).success).toBe(false);
		expect(RequestOwnAccountErasureSchema.safeParse({ password: "secret", extra: true }).success).toBe(false);
	});

	it("need support's reason to be long enough, trimmed", () => {
		expect(RequestAccountErasureBySupportSchema.parse({ reason: "  Asked by email  " })).toStrictEqual({ reason: "Asked by email" });
		expect(RequestAccountErasureBySupportSchema.safeParse({ reason: "x".repeat(ACCOUNT_ERASURE_REASON_MIN_LENGTH - 1) }).success).toBe(false);
	});

	it("describe a request and the person's view of it", () => {
		const request = {
			id: "e-1",
			userId: "u-1",
			status: "PENDING",
			requestedBy: "self",
			reason: null,
			requestedAt: AT,
			scheduledFor: AT,
			cancelledAt: null,
			completedAt: null,
		};
		expect(AccountErasureResponseSchema.parse(request)).toStrictEqual(request);
		expect(OwnAccountErasureResponseSchema.parse({ erasure: null })).toStrictEqual({ erasure: null });
	});
});

describe("the personal-data export contracts", () => {
	it("allow lower-case, dash-separated section names only (they become file names)", () => {
		expect(PersonalDataSectionNameSchema.safeParse("feature-flags").success).toBe(true);
		expect(PersonalDataSectionNameSchema.safeParse("../etc").success).toBe(false);
	});

	it("describe the manifest", () => {
		const manifest = { formatVersion: 1, generatedAt: AT, userId: "u-1", sections: [{ name: "account", file: "account.json", description: "Account", records: 1 }] };
		expect(PersonalDataManifestSchema.parse(manifest)).toStrictEqual(manifest);
		expect(PersonalDataManifestSchema.safeParse({ ...manifest, formatVersion: 2 }).success).toBe(false);
	});
});
