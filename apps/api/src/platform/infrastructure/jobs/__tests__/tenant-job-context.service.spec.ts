import type { TenantJobContext } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { TenantEnumeratorService } from "../tenant-enumerator.service";
import { RequestContextService } from "../../context/request-context";
import { TenantJobSigningNotConfiguredError, UnverifiedTenantJobError } from "@kit/jobs";

import { TenantJobContextService } from "../tenant-job-context.service";

/** TEST-ONLY job signing secret (≥ 32 characters, never a real value). */
const TEST_JOB_SECRET = "test-only-tenant-job-hmac-secret-not-for-real-0005";
const ONE_MINUTE_MS = 60_000;

const requestContext = new RequestContextService();

function serviceWithSecret(secret: string = TEST_JOB_SECRET): TenantJobContextService {
	return new TenantJobContextService(createTestTypedConfig({ TENANT_JOB_HMAC_SECRET: secret }), requestContext);
}

function unsignedContext(expiresAt: number): Omit<TenantJobContext, "signature"> {
	return {
		tenantId: "00000000-0000-4000-8000-000000000001",
		initiatingActorId: null,
		purpose: "rewards.auto_publish",
		correlationId: "test",
		issuedAt: expiresAt - ONE_MINUTE_MS,
		expiresAt,
	};
}

describe("TenantJobContextService", () => {
	it("signs and verifies tenant job context", () => {
		const service = serviceWithSecret();
		const signed = service.sign(unsignedContext(Date.now() + ONE_MINUTE_MS));

		expect(service.verify(signed)).toBe(true);
	});

	it("rejects expired context", () => {
		const service = serviceWithSecret();
		const signed = service.sign(unsignedContext(Date.now() - ONE_MINUTE_MS));

		expect(service.verify(signed)).toBe(false);
	});

	it("rejects a context signed with a different secret", () => {
		const signed = serviceWithSecret("test-only-other-tenant-job-secret-not-for-real-06").sign(unsignedContext(Date.now() + ONE_MINUTE_MS));

		expect(serviceWithSecret().verify(signed)).toBe(false);
	});

	it("rejects a signature of the wrong length without comparing it", () => {
		const service = serviceWithSecret();
		const signed = service.sign(unsignedContext(Date.now() + ONE_MINUTE_MS));

		expect(service.verify({ ...signed, signature: signed.signature.slice(1) })).toBe(false);
	});

	it("lists the active and restricted tenants, and signs a short-lived job context for one", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("tenant.findMany", [{ id: "tenant-1" }, { id: "tenant-2" }]);
		const service = serviceWithSecret();
		const enumerator = new TenantEnumeratorService(prisma.transactions(), service);

		await expect(enumerator.listActiveTenantIds()).resolves.toStrictEqual(["tenant-1", "tenant-2"]);
		const context = enumerator.buildTenantJobContext("tenant-1", "rewards.auto_publish");

		expect(prisma.argsOf("tenant.findMany")).toStrictEqual([{ where: { lifecycleState: { in: ["ACTIVE", "RESTRICTED"] }, isDeleted: false }, select: { id: true } }]);
		expect(service.verify(context)).toBe(true);
		expect(context.expiresAt - context.issuedAt).toBe(5 * ONE_MINUTE_MS);
		expect(context.correlationId).toBe(`rewards.auto_publish:tenant-1:${String(context.issuedAt)}`);
	});

	it("rejects a tampered context", () => {
		const service = serviceWithSecret();
		const signed = service.sign(unsignedContext(Date.now() + ONE_MINUTE_MS));

		expect(service.verify({ ...signed, tenantId: "00000000-0000-4000-8000-000000000002" })).toBe(false);
	});

	it("fails closed without TENANT_JOB_HMAC_SECRET: no default secret, signing throws, verification rejects", () => {
		const unconfigured = new TenantJobContextService(createTestTypedConfig(), requestContext);
		const signedElsewhere = serviceWithSecret().sign(unsignedContext(Date.now() + ONE_MINUTE_MS));

		expect(() => unconfigured.sign(unsignedContext(Date.now() + ONE_MINUTE_MS))).toThrow(TenantJobSigningNotConfiguredError);
		expect(unconfigured.verify(signedElsewhere)).toBe(false);
	});
});

describe("TenantJobContextService.runVerified (tenant isolation plan D.1)", () => {
	it("runs the work with the verified tenant and the job's correlation id on every log line", async () => {
		const service = serviceWithSecret();
		const signed = service.sign(unsignedContext(Date.now() + ONE_MINUTE_MS));

		const fields = await service.runVerified(signed, () => Promise.resolve(requestContext.logFields()));

		expect(fields).toStrictEqual({ correlationId: signed.correlationId, tenantId: signed.tenantId });
		expect(requestContext.logFields()).toBeUndefined();
	});

	it("never runs the work for a context that does not verify: tampered, expired or unsigned", async () => {
		const service = serviceWithSecret();
		const signed = service.sign(unsignedContext(Date.now() + ONE_MINUTE_MS));
		const expired = service.sign(unsignedContext(Date.now() - ONE_MINUTE_MS));
		let ran = false;
		const work = (): Promise<void> => {
			ran = true;
			return Promise.resolve();
		};

		await expect(service.runVerified({ ...signed, tenantId: "00000000-0000-4000-8000-000000000002" }, work)).rejects.toThrow(UnverifiedTenantJobError);
		await expect(service.runVerified(expired, work)).rejects.toThrow(`The tenant job context for "${signed.purpose}" does not verify`);
		expect(ran).toBe(false);
	});
});
