import "reflect-metadata";
import { Reflector } from "@nestjs/core";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { ThrottlerStorageService, type ThrottlerModuleOptions } from "@nestjs/throttler";
import { describe, expect, it } from "vitest";

import { RateLimitError } from "@kit/core";

import type { RateLimitRefusal } from "../../refusal-log";
import type { RateLimitSubjectKind } from "../../rate-limiter.port";
import { PolicyThrottlerGuard, RATE_LIMIT_HEADER, RATE_LIMIT_POLICY_HEADER, type PolicyThrottlerPorts } from "../policy-throttler.guard";

/** A request as the guard reads it: its IP (the default tracker) and whether it is authenticated. */
interface TestRequest {
	readonly ip: string;
	readonly authenticated: boolean;
	readonly exempt: boolean;
	readonly headers: Record<string, string>;
}

/** A Fastify-like reply that records the headers it was given. */
class TestReply {
	public readonly sent: Record<string, string> = {};

	/** Records one header, as Fastify's `reply.header` does. */
	public header(name: string, value: string): this {
		this.sent[name] = value;
		return this;
	}
}

/** The route the guard protects: any controller class and handler will do (the class name keys the counters). */
class WidgetsController {
	/** The protected handler, bound so it can be handed to the execution context. */
	public readonly list = (): string => "ok";
}

const listWidgets = new WidgetsController().list;

/** The guard under test, keeping the throttlers named in `kept`. */
class TestGuard extends PolicyThrottlerGuard {
	public constructor(
		options: ThrottlerModuleOptions,
		ports: PolicyThrottlerPorts,
		private readonly _kept: ReadonlySet<string>,
	) {
		super(options, new ThrottlerStorageService(), new Reflector(), ports);
	}

	protected keeps(throttlerName: string): boolean {
		return this._kept.has(throttlerName);
	}
}

/** Ports that answer from the request and record refusals. */
function portsRecording(refusals: RateLimitRefusal[]): PolicyThrottlerPorts {
	return {
		exemptionFor: (request: object): Promise<string | null> => Promise.resolve("exempt" in request && request.exempt === true ? "load-test key" : null),
		recordRefusal: (refusal: RateLimitRefusal): Promise<void> => {
			refusals.push(refusal);
			return Promise.resolve();
		},
		isAuthenticated: (request: object): boolean => "authenticated" in request && request.authenticated === true,
		policyNameOf: (throttlerName: string): string => throttlerName.toUpperCase(),
		isSecurityThrottler: (throttlerName: string): boolean => throttlerName === "strict",
		subjectKindOf: (throttlerName: string): RateLimitSubjectKind => (throttlerName === "default" ? "principal" : "ip"),
	};
}

/** Runs the guard once for a request, answering with the reply that recorded the headers. */
async function hit(guard: TestGuard, request: TestRequest): Promise<TestReply> {
	const reply = new TestReply();
	await guard.canActivate(new ExecutionContextHost([request, reply], WidgetsController, listWidgets));
	return reply;
}

const MINUTE_MS = 60_000;

/** A booted guard over the given throttlers (each test gets its own storage, so counts never leak between tests). */
async function guardOver(throttlers: ThrottlerModuleOptions, kept: readonly string[], refusals: RateLimitRefusal[] = []): Promise<TestGuard> {
	const guard = new TestGuard(throttlers, portsRecording(refusals), new Set(kept));
	await guard.onModuleInit();
	return guard;
}

const USER: TestRequest = { ip: "203.0.113.7", authenticated: true, exempt: false, headers: {} };
const ANONYMOUS: TestRequest = { ip: "203.0.113.8", authenticated: false, exempt: false, headers: {} };

describe("PolicyThrottlerGuard", () => {
	it("sends the RateLimit headers to an authenticated caller, and nothing to an anonymous one", async () => {
		const guard = await guardOver({ throttlers: [{ name: "default", limit: 10, ttl: MINUTE_MS }] }, ["default"]);

		const user = await hit(guard, USER);
		expect(user.sent).toEqual({ [RATE_LIMIT_POLICY_HEADER]: '"DEFAULT";q=10;w=60', [RATE_LIMIT_HEADER]: '"DEFAULT";r=9;t=60' });
		expect((await hit(guard, ANONYMOUS)).sent).toEqual({});
	});

	it("sends the headers of the policy nearest its limit when several apply", async () => {
		const guard = await guardOver(
			{
				throttlers: [
					{ name: "default", limit: 2, ttl: MINUTE_MS },
					{ name: "webhook", limit: 100, ttl: MINUTE_MS },
				],
			},
			["default", "webhook"],
		);

		expect((await hit(guard, USER)).sent[RATE_LIMIT_POLICY_HEADER]).toBe('"DEFAULT";q=2;w=60');
	});

	it("runs only the throttlers it keeps", async () => {
		const guard = await guardOver(
			{
				throttlers: [
					{ name: "preAuth", limit: 1, ttl: MINUTE_MS },
					{ name: "default", limit: 50, ttl: MINUTE_MS },
				],
			},
			["default"],
		);

		await hit(guard, USER);
		expect((await hit(guard, USER)).sent[RATE_LIMIT_POLICY_HEADER]).toBe('"DEFAULT";q=50;w=60');
	});

	it("refuses a request over the limit with RateLimitError and Retry-After, recording the refusal", async () => {
		const refusals: RateLimitRefusal[] = [];
		const guard = await guardOver({ throttlers: [{ name: "default", limit: 1, ttl: MINUTE_MS }] }, ["default"], refusals);

		await hit(guard, USER);
		const refused = hit(guard, USER);
		await expect(refused).rejects.toBeInstanceOf(RateLimitError);
		await expect(refused).rejects.toMatchObject({ details: { retryAfterSeconds: 60 } });
		expect(refusals).toEqual([{ policyName: "DEFAULT", subject: { kind: "principal", id: "203.0.113.7" }, penalized: false }]);
	});

	it("marks a refusal penalised when a security throttler blocks for longer than its window", async () => {
		const refusals: RateLimitRefusal[] = [];
		const guard = await guardOver({ throttlers: [{ name: "strict", limit: 1, ttl: MINUTE_MS, blockDuration: 2 * MINUTE_MS }] }, ["strict"], refusals);

		await hit(guard, ANONYMOUS);
		await expect(hit(guard, ANONYMOUS)).rejects.toBeInstanceOf(RateLimitError);
		expect(refusals).toEqual([{ policyName: "STRICT", subject: { kind: "ip", id: "203.0.113.8" }, penalized: true }]);
	});

	it("counts but never refuses exempt traffic, and records no refusal for it", async () => {
		const refusals: RateLimitRefusal[] = [];
		const guard = await guardOver({ throttlers: [{ name: "default", limit: 1, ttl: MINUTE_MS }] }, ["default"], refusals);
		const exempt: TestRequest = { ...USER, exempt: true };

		await hit(guard, exempt);
		await expect(hit(guard, exempt)).resolves.toBeInstanceOf(TestReply);
		expect(refusals).toEqual([]);
	});

	it("treats an unnamed throttler as `default`, as Nest names it", async () => {
		const guard = await guardOver({ throttlers: [{ limit: 5, ttl: MINUTE_MS }] }, ["default"]);

		expect(listWidgets()).toBe("ok");
		expect((await hit(guard, USER)).sent[RATE_LIMIT_POLICY_HEADER]).toBe('"DEFAULT";q=5;w=60');
	});
});
