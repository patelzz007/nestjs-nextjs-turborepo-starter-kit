import { describe, expect, it } from "vitest";

import {
	signTenantJobContext,
	TenantJobSigningNotConfiguredError,
	UnverifiedTenantJobError,
	verifyTenantJobContext,
	type TenantJobContext,
	type TenantJobSigningKey,
} from "../tenant-job-signature";

const KEY: TenantJobSigningKey = { secret: "s".repeat(64), secretName: "JOB_SECRET" };
const NO_KEY: TenantJobSigningKey = { secret: null, secretName: "JOB_SECRET" };
const NOW = 1_790_000_000_000;

const UNSIGNED: Omit<TenantJobContext, "signature"> = {
	tenantId: "t-1",
	initiatingActorId: null,
	purpose: "export",
	correlationId: "corr-1",
	issuedAt: NOW,
	expiresAt: NOW + 60_000,
};

describe("tenant job signatures", () => {
	it("signs deterministically and verifies its own signature before expiry", () => {
		const signed = signTenantJobContext(KEY, UNSIGNED);

		expect(signed.signature).toMatch(/^[0-9a-f]{64}$/);
		expect(signTenantJobContext(KEY, UNSIGNED)).toEqual(signed);
		expect(verifyTenantJobContext(KEY, signed, NOW)).toBe(true);
	});

	it("rejects an altered field, a different key, a truncated signature and an expired context", () => {
		const signed = signTenantJobContext(KEY, UNSIGNED);

		expect(verifyTenantJobContext(KEY, { ...signed, tenantId: "t-2" }, NOW)).toBe(false);
		expect(verifyTenantJobContext({ ...KEY, secret: "other" }, signed, NOW)).toBe(false);
		expect(verifyTenantJobContext(KEY, { ...signed, signature: signed.signature.slice(1) }, NOW)).toBe(false);
		expect(verifyTenantJobContext(KEY, signed, NOW + 60_001)).toBe(false);
	});

	it("fails closed without a secret: signing throws, verifying rejects", () => {
		expect((): TenantJobContext => signTenantJobContext(NO_KEY, UNSIGNED)).toThrow(new TenantJobSigningNotConfiguredError("JOB_SECRET"));
		expect(verifyTenantJobContext(NO_KEY, { ...UNSIGNED, signature: "x" }, NOW)).toBe(false);
	});

	it("names the job a context that does not verify refused", () => {
		expect(new UnverifiedTenantJobError("export")).toMatchObject({
			name: "UnverifiedTenantJobError",
			message: 'The tenant job context for "export" does not verify; the job was not run.',
		});
	});
});
