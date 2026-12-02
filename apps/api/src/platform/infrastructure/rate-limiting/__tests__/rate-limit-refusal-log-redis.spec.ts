import { Logger } from "@nestjs/common";
import Redis from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import type { RateLimitSubject } from "../../../application/ports/rate-limiter.port";
import { RateLimitRefusalLog, REFUSAL_STREAM_MAX_ENTRIES, SUBJECT_REF_TTL_SECONDS } from "../rate-limit-refusal-log";

const config = createTestTypedConfig();
const SUBJECT: RateLimitSubject = { kind: "ip", id: "203.0.113.42" };
const ADDED_AT_MS = 1_790_000_000_000;

let redis: Redis;

beforeEach(() => {
	redis = new Redis({ lazyConnect: true });
	vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("RateLimitRefusalLog with Redis", () => {
	it("keeps the subject behind its reference for a day and appends the masked refusal to the capped stream", async () => {
		const set = vi.spyOn(redis, "set").mockResolvedValue("OK");
		const xadd = vi.spyOn(redis, "xadd").mockResolvedValue("1-0");
		const log = new RateLimitRefusalLog(config, redis);
		const ref = log.subjectRef("SECURITY_ROUTES", SUBJECT);

		await log.record({ policyName: "SECURITY_ROUTES", subject: SUBJECT, penalized: true });
		await log.record({ policyName: "SECURITY_ROUTES", subject: SUBJECT, penalized: false });

		expect(set).toHaveBeenCalledWith(
			config.redisNamespace.key(`rl:ref:${ref}`),
			JSON.stringify({ policyName: "SECURITY_ROUTES", kind: "ip", id: "203.0.113.42" }),
			"EX",
			SUBJECT_REF_TTL_SECONDS,
		);
		const streamKey = config.redisNamespace.key("rl:refusals");
		expect(xadd.mock.calls).toStrictEqual([
			[streamKey, "MAXLEN", "~", REFUSAL_STREAM_MAX_ENTRIES, "*", "policy", "SECURITY_ROUTES", "kind", "ip", "subject", "203.0.113.•", "penalized", "1", "ref", ref],
			[streamKey, "MAXLEN", "~", REFUSAL_STREAM_MAX_ENTRIES, "*", "policy", "SECURITY_ROUTES", "kind", "ip", "subject", "203.0.113.•", "penalized", "0", "ref", ref],
		]);
	});

	it("never fails the refusal when Redis cannot take the entry", async () => {
		vi.spyOn(redis, "set").mockRejectedValue(new Error("connect ECONNREFUSED"));
		const log = new RateLimitRefusalLog(config, redis);

		await expect(log.record({ policyName: "PRE_AUTH", subject: SUBJECT, penalized: false })).resolves.toBeUndefined();
	});

	it("reads the newest refusals with their time, skipping an entry it cannot read", async () => {
		const xrevrange = vi.spyOn(redis, "xrevrange").mockResolvedValue([
			[`${String(ADDED_AT_MS)}-0`, ["policy", "PRE_AUTH", "kind", "ip", "subject", "203.0.113.•", "penalized", "0", "ref", "ref-1"]],
			[`${String(ADDED_AT_MS - 1)}-3`, ["policy", "PRE_AUTH", "kind", "ip"]],
			["not-an-id", ["policy", "PRE_AUTH", "kind", "ip", "subject", "203.0.113.•", "penalized", "1", "ref", "ref-2"]],
		]);

		const recent = await new RateLimitRefusalLog(config, redis).recent(ADDED_AT_MS - 1_000, 50);

		expect(recent).toStrictEqual([{ policyName: "PRE_AUTH", subjectKind: "ip", maskedSubject: "203.0.113.•", subjectRef: "ref-1", penalized: false, atEpochMs: ADDED_AT_MS }]);
		expect(xrevrange).toHaveBeenCalledWith(config.redisNamespace.key("rl:refusals"), "+", String(ADDED_AT_MS - 1_000), "COUNT", 50);
	});

	it("resolves a reference to its policy and subject while it lasts, and nothing once gone or unreadable", async () => {
		vi.spyOn(redis, "get")
			.mockResolvedValueOnce(JSON.stringify({ policyName: "PRE_AUTH", kind: "ip", id: "203.0.113.42" }))
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce(JSON.stringify({ policyName: "PRE_AUTH" }));
		const log = new RateLimitRefusalLog(config, redis);

		await expect(log.resolveSubject("ref-1")).resolves.toStrictEqual({ policyName: "PRE_AUTH", subject: SUBJECT });
		await expect(log.resolveSubject("ref-1")).resolves.toBeNull();
		await expect(log.resolveSubject("ref-1")).resolves.toBeNull();
	});
});
