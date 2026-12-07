import { Logger } from "@nestjs/common";
import Redis from "ioredis";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { RateLimitRefusalLog } from "../rate-limit-refusal-log";

// The log's behaviour is @kit/rate-limit's (tested there); this covers the API's binding: its Redis namespace,
// its server secret and its Nest logger.

afterEach(() => {
	vi.restoreAllMocks();
});

describe("RateLimitRefusalLog (API binding)", () => {
	it("writes under the API's Redis namespace and logs through Nest", async () => {
		const config = createTestTypedConfig();
		const redis = new Redis({ lazyConnect: true });
		const set = vi.spyOn(redis, "set").mockResolvedValue("OK");
		vi.spyOn(redis, "xadd").mockResolvedValue("1-0");
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
		const log = new RateLimitRefusalLog(config, redis);

		await log.record({ policyName: "PRE_AUTH", subject: { kind: "ip", id: "203.0.113.42" }, penalized: false });

		const [[key] = []] = set.mock.calls;
		expect(key).toBe(config.redisNamespace.key(`rl:ref:${log.subjectRef("PRE_AUTH", { kind: "ip", id: "203.0.113.42" })}`));
		expect(warn).toHaveBeenCalledWith("rate_limit.refused policy=PRE_AUTH subjectKind=ip penalized=false");
		redis.disconnect();
	});
});
