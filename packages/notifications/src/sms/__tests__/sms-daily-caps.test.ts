import { describe, expect, it } from "vitest";

import { MemoryRateLimiter, type RateLimitDecision, type RateLimiter, type RateLimitRequest } from "@kit/rate-limit";

import { SMS_CAP_WINDOW_MS, SmsDailyCaps, type SmsDailyCapSettings } from "../sms-daily-caps";

const START = 1_800_000_000_000;
const MAX_KEYS = 100;
const SETTINGS: SmsDailyCapSettings = { perRecipientDailyLimit: 2, perTenantDailyLimit: 3, recipientPolicyName: "SMS_RECIPIENT_DAILY", tenantPolicyName: "SMS_TENANT_DAILY" };
const TENANT = "tenant-1";

interface Harness {
	readonly caps: SmsDailyCaps;
	readonly clock: { now: number };
	readonly requests: RateLimitRequest[];
}

/** A real in-memory limiter, with every request it is asked recorded. */
function setup(): Harness {
	const clock = { now: START };
	const memory = new MemoryRateLimiter({ maxKeys: MAX_KEYS, now: (): number => clock.now });
	const requests: RateLimitRequest[] = [];
	const recording: RateLimiter = {
		consume: (request: RateLimitRequest): Promise<RateLimitDecision> => {
			requests.push(request);
			return memory.consume(request);
		},
		acquire: memory.acquire.bind(memory),
		release: memory.release.bind(memory),
		liftPenalty: memory.liftPenalty.bind(memory),
	};
	return { caps: new SmsDailyCaps(recording, SETTINGS), clock, requests };
}

describe("SmsDailyCaps", () => {
	it("allows a number its daily cap, then refuses it until the window has passed", async () => {
		const { caps, clock } = setup();

		expect(await caps.allow("number-a", null)).toBe(true);
		expect(await caps.allow("number-a", null)).toBe(true);
		expect(await caps.allow("number-a", null)).toBe(false);
		expect(await caps.allow("number-b", null)).toBe(true);

		clock.now += SMS_CAP_WINDOW_MS * 2;
		expect(await caps.allow("number-a", null)).toBe(true);
	});

	it("caps a tenant across all its numbers", async () => {
		const { caps } = setup();

		expect(await caps.allow("n1", TENANT)).toBe(true);
		expect(await caps.allow("n2", TENANT)).toBe(true);
		expect(await caps.allow("n3", TENANT)).toBe(true);
		expect(await caps.allow("n4", TENANT)).toBe(false);
		expect(await caps.allow("n4", null)).toBe(true);
	});

	it("asks the tenant cap only once the number's cap allowed it, and fails closed on both", async () => {
		const { caps, requests } = setup();

		await caps.allow("n1", TENANT);
		await caps.allow("n1", TENANT);
		await caps.allow("n1", TENANT);

		const tenantRequests = requests.filter((request: RateLimitRequest): boolean => request.policyName === SETTINGS.tenantPolicyName);
		expect(tenantRequests).toHaveLength(2);
		expect(requests.every((request: RateLimitRequest): boolean => request.failMode === "closed")).toBe(true);
		expect(requests.map((request: RateLimitRequest): string => request.subject.kind)).toEqual(["destination", "tenant", "destination", "tenant", "destination"]);
	});
});
