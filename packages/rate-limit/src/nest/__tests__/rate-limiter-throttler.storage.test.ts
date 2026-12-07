import "reflect-metadata";
import { Global, Module } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";

import { MemoryRateLimiter } from "../../memory-rate-limiter";
import { RATE_LIMITER, type RateLimitDecision, type RateLimiter, type RateLimitRequest } from "../../rate-limiter.port";
import { SECURITY_PENALTY } from "../../security-penalty";
import { RateLimiterThrottlerStorage } from "../rate-limiter-throttler.storage";
import { THROTTLER_POLICIES, ThrottlerPolicies, type ThrottlerPolicy } from "../throttler-policies";
import { ThrottlerStorageModule } from "../throttler-storage.module";

const WINDOW_MS = 60_000;
const LIMIT = 2;
const MS_PER_SECOND = 1_000;
/** A window boundary: the whole window is left. */
const WINDOW_START = WINDOW_MS * 1_000;
const TEST_MAX_KEYS = 100;

/** A product's throttlers, as a product would declare them. */
const POLICIES = new ThrottlerPolicies({
	preAuth: { policyName: "PRE_AUTH", subjectKind: "ip", security: true },
	strict: { policyName: "SECURITY_ROUTES", subjectKind: "ip", security: true },
	default: { policyName: "AUTHENTICATED_ROUTES", subjectKind: "principal", security: false },
	webhook: { policyName: "WEBHOOK", subjectKind: "ip", security: false },
});

/** The kit's real in-memory limiter, recording what it was asked. */
class RecordingLimiter extends MemoryRateLimiter {
	public readonly requests: RateLimitRequest[] = [];

	public override consume(request: RateLimitRequest): Promise<RateLimitDecision> {
		this.requests.push(request);
		return super.consume(request);
	}
}

function limiter(now?: () => number): RecordingLimiter {
	return new RecordingLimiter({ maxKeys: TEST_MAX_KEYS, ...(now === undefined ? {} : { now }) });
}

describe("ThrottlerPolicies", () => {
	it("answers each throttler's policy name, subject and security", () => {
		expect(["preAuth", "strict", "default", "webhook"].map((name: string): string => POLICIES.policyNameOf(name))).toEqual([
			"PRE_AUTH",
			"SECURITY_ROUTES",
			"AUTHENTICATED_ROUTES",
			"WEBHOOK",
		]);
		expect(POLICIES.subjectKindOf("default")).toBe("principal");
		expect(POLICIES.isSecurity("preAuth")).toBe(true);
		expect(POLICIES.isSecurity("webhook")).toBe(false);
	});

	it("counts an unknown throttler under its own name, by address, failing open", () => {
		expect(POLICIES.policyNameOf("custom")).toBe("custom");
		expect(POLICIES.subjectKindOf("custom")).toBe("ip");
		expect(POLICIES.isSecurity("custom")).toBe(false);
	});

	it("keeps its own copy of the table", () => {
		const table: Record<string, ThrottlerPolicy> = { only: { policyName: "ONLY", subjectKind: "ip", security: true } };
		const policies = new ThrottlerPolicies(table);
		Object.assign(table, { later: { policyName: "LATER", subjectKind: "ip", security: true } });

		expect(policies.policyNameOf("later")).toBe("later");
	});
});

describe("RateLimiterThrottlerStorage", () => {
	it("answers @nestjs/throttler in whole seconds and blocks past the limit", async () => {
		const storage = new RateLimiterThrottlerStorage(
			limiter((): number => WINDOW_START),
			POLICIES,
		);

		expect(await storage.increment("k", WINDOW_MS, LIMIT, 0, "default")).toEqual({
			totalHits: 1,
			timeToExpire: WINDOW_MS / MS_PER_SECOND,
			isBlocked: false,
			timeToBlockExpire: 0,
		});
		await storage.increment("k", WINDOW_MS, LIMIT, 0, "default");
		expect(await storage.increment("k", WINDOW_MS, LIMIT, 0, "default")).toEqual({
			totalHits: LIMIT + 1,
			timeToExpire: WINDOW_MS / MS_PER_SECOND,
			isBlocked: true,
			timeToBlockExpire: WINDOW_MS / MS_PER_SECOND,
		});
	});

	it("gives the security throttlers the penalty and a closed fail mode, the others neither", async () => {
		const recording = limiter();
		const storage = new RateLimiterThrottlerStorage(recording, POLICIES);
		await storage.increment("a", WINDOW_MS, LIMIT, 0, "strict");
		await storage.increment("b", WINDOW_MS, LIMIT, 0, "preAuth");
		await storage.increment("c", WINDOW_MS, LIMIT, 0, "default");
		await storage.increment("d", WINDOW_MS, LIMIT, 0, "webhook");

		const asked = recording.requests.map((request) => ({
			policy: request.policyName,
			failMode: request.failMode,
			penalty: request.rule.algorithm === "sliding-window" ? request.rule.penalty : null,
			kind: request.subject.kind,
		}));
		expect(asked).toEqual([
			{ policy: "SECURITY_ROUTES", failMode: "closed", penalty: SECURITY_PENALTY, kind: "ip" },
			{ policy: "PRE_AUTH", failMode: "closed", penalty: SECURITY_PENALTY, kind: "ip" },
			{ policy: "AUTHENTICATED_ROUTES", failMode: "open", penalty: null, kind: "principal" },
			{ policy: "WEBHOOK", failMode: "open", penalty: null, kind: "ip" },
		]);
	});
});

describe("ThrottlerStorageModule.forPolicies", () => {
	it("provides one storage over the product's limiter and policies", async () => {
		const shared = limiter();

		/** The product's global rate-limiting module. */
		@Global()
		@Module({ providers: [{ provide: RATE_LIMITER, useValue: shared }], exports: [RATE_LIMITER] })
		class LimiterModule {}

		const moduleRef = await Test.createTestingModule({ imports: [LimiterModule, ThrottlerStorageModule.forPolicies(POLICIES)] }).compile();
		const storage = moduleRef.get(RateLimiterThrottlerStorage);
		await storage.increment("k", WINDOW_MS, LIMIT, 0, "preAuth");

		expect(moduleRef.get<ThrottlerPolicies>(THROTTLER_POLICIES)).toBe(POLICIES);
		expect(shared.requests.map((request) => request.policyName)).toEqual(["PRE_AUTH"]);
		expect(moduleRef.get<RateLimiter>(RATE_LIMITER)).toBe(shared);
		await moduleRef.close();
	});
});
