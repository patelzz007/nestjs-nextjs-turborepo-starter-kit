import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { Reflector } from "@nestjs/core";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { APP_VERSION_HEADER, CLIENT_PLATFORM_HEADER, DEVICE_ID_HEADER, type FeatureFlagKey } from "@workspace/shared";
import { firstValueFrom, take } from "rxjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { describeRoutes, mountWithRecorder, type Mounted } from "../../../../../../e2e/support/controller-harness";
import { createHttpContext, testRequest } from "../../../../../../e2e/support/http-execution-context";
import { handlerOf } from "../../../../../../e2e/support/route-metadata";
import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import type { FlagCheckSubject } from "../../../application/ports/feature-flags.port";
import { FeatureUnavailableError } from "../../../domain/errors/feature-flag.errors";
import { DynamicConfigsController } from "../dynamic-configs.controller";
import { ExperimentsController } from "../experiments.controller";
import { FEATURE_FLAG_STREAM_KEEPALIVE_MS, FeatureFlagsClientController } from "../feature-flags-client.controller";
import { FeatureFlagsController } from "../feature-flags.controller";
import { FlagGroupsController } from "../flag-groups.controller";
import { FlagPromotionController } from "../flag-promotion.controller";
import { FeatureFlagGuard, REQUIRED_FEATURE_FLAG_KEY, RequireFeatureFlag } from "../require-feature-flag";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the services' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const KEY = { key: "showcase" };
const REVISION = { key: "showcase", number: 4 };
const REASON = { reason: "Roll out to staff first" };
const SUBJECT = { subject: { userId: "user-1" } };
const EXPERIMENT = { experimentId: "experiment-1" };
const GROUP = { groupId: "group-1" };
const OK = { ok: true };
const FILE = { kind: "flag", key: "showcase" };

describeRoutes(FeatureFlagsController, "controller", [
	{ handler: "list", args: [ACTOR], calls: "list", with: [ACTOR] },
	{ handler: "environment", args: [], calls: "environmentInfo", with: [], synchronous: true },
	{ handler: "subjects", args: [ACTOR, { kind: "user", search: "ada" }], calls: "searchSubjects", with: [ACTOR, { kind: "user", search: "ada" }] },
	{ handler: "detail", args: [ACTOR, KEY], calls: "detail", with: [ACTOR, "showcase"] },
	{ handler: "revisions", args: [ACTOR, KEY], calls: "revisions", with: [ACTOR, "showcase"] },
	{ handler: "saveRevision", args: [ACTOR, KEY, REASON], calls: "saveRevision", with: [ACTOR, "showcase", REASON] },
	{ handler: "decide", args: [ACTOR, REVISION, REASON], calls: "decideRevision", with: [ACTOR, "showcase", 4, REASON] },
	{ handler: "setKillSwitch", args: [ACTOR, KEY, REASON], calls: "setKillSwitch", with: [ACTOR, "showcase", REASON] },
	{ handler: "setOverride", args: [ACTOR, KEY, REASON], calls: "setOverride", with: [ACTOR, "showcase", REASON] },
	{
		handler: "removeOverride",
		args: [ACTOR, { key: "showcase", overrideId: "override-1" }, REASON],
		calls: "removeOverride",
		with: [ACTOR, "showcase", "override-1"],
		replies: OK,
	},
	{ handler: "check", args: [KEY, SUBJECT], calls: "checkFlag", with: ["showcase", SUBJECT.subject] },
]);

describeRoutes(DynamicConfigsController, "controller", [
	{ handler: "list", args: [ACTOR], calls: "list", with: [ACTOR] },
	{ handler: "detail", args: [ACTOR, KEY], calls: "detail", with: [ACTOR, "showcase"] },
	{ handler: "revisions", args: [ACTOR, KEY], calls: "revisions", with: [ACTOR, "showcase"] },
	{ handler: "saveRevision", args: [ACTOR, KEY, REASON], calls: "saveRevision", with: [ACTOR, "showcase", REASON] },
	{ handler: "decide", args: [ACTOR, REVISION, REASON], calls: "decideRevision", with: [ACTOR, "showcase", 4, REASON] },
	{ handler: "check", args: [KEY, SUBJECT], calls: "checkConfig", with: ["showcase", SUBJECT.subject] },
]);

describeRoutes(ExperimentsController, "controller", [
	{ handler: "list", args: [ACTOR], calls: "list", with: [ACTOR] },
	{ handler: "metrics", args: [], calls: "metrics", with: [], synchronous: true },
	{ handler: "create", args: [ACTOR, REASON], calls: "create", with: [ACTOR, REASON] },
	{ handler: "detail", args: [ACTOR, EXPERIMENT], calls: "detail", with: [ACTOR, "experiment-1"] },
	{ handler: "update", args: [ACTOR, EXPERIMENT, REASON], calls: "update", with: [ACTOR, "experiment-1", REASON] },
	{ handler: "start", args: [ACTOR, EXPERIMENT, REASON], calls: "start", with: [ACTOR, "experiment-1", REASON] },
	{ handler: "stop", args: [ACTOR, EXPERIMENT, REASON], calls: "stop", with: [ACTOR, "experiment-1", REASON] },
]);

describeRoutes(FlagGroupsController, "controller", [
	{ handler: "list", args: [ACTOR], calls: "list", with: [ACTOR] },
	{ handler: "create", args: [ACTOR, REASON], calls: "create", with: [ACTOR, REASON] },
	{ handler: "find", args: [ACTOR, GROUP], calls: "find", with: [ACTOR, "group-1"] },
	{ handler: "update", args: [ACTOR, GROUP, REASON], calls: "update", with: [ACTOR, "group-1", REASON] },
	{ handler: "remove", args: [ACTOR, GROUP, REASON], calls: "remove", with: [ACTOR, "group-1"], replies: OK },
	{ handler: "members", args: [ACTOR, GROUP, { page: 1 }], calls: "members", with: [ACTOR, "group-1", { page: 1 }] },
	{ handler: "changeMembers", args: [ACTOR, GROUP, REASON], calls: "changeMembers", with: [ACTOR, "group-1", REASON] },
]);

describeRoutes(FlagPromotionController, "controller", [
	{ handler: "export", args: [ACTOR, FILE], calls: "export", with: [ACTOR, FILE] },
	{ handler: "preview", args: [ACTOR, { file: FILE }], calls: "preview", with: [ACTOR, FILE] },
	{ handler: "import", args: [ACTOR, { file: FILE, reason: "Promote from staging" }], calls: "import", with: [ACTOR, FILE, "Promote from staging"] },
]);

const DEVICE_ID = "0199d0c0-0000-7000-8000-0000000000d1";

/** A request carrying the given client headers, named as the clients send them (Fastify lower-cases them). */
function requestWith(headers: Readonly<Record<string, string>>): object {
	return testRequest({ headers: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value])) });
}

describeRoutes(FeatureFlagsClientController, "controller", [
	{
		handler: "bundle",
		args: [ACTOR, { app: "mobile", tenantId: "org-1", locationId: "location-1", locale: "en" }, requestWith({})],
		calls: "bundle",
		with: [{ app: "mobile", userId: "user-1", tenantId: "org-1", locationId: "location-1", deviceId: null, platform: null, appVersion: null, locale: "en" }],
	},
	{
		handler: "bundle",
		args: [ACTOR, { app: "web" }, requestWith({})],
		calls: "bundle",
		with: [{ app: "web", userId: "user-1", tenantId: null, locationId: null, deviceId: null, platform: "web", appVersion: null, locale: null }],
	},
	{
		handler: "bundle",
		args: [ACTOR, { app: "mobile" }, requestWith({ [DEVICE_ID_HEADER]: DEVICE_ID, [CLIENT_PLATFORM_HEADER]: "ios", [APP_VERSION_HEADER]: "1.4.2" })],
		calls: "bundle",
		with: [{ app: "mobile", userId: "user-1", tenantId: null, locationId: null, deviceId: DEVICE_ID, platform: "ios", appVersion: "1.4.2", locale: null }],
	},
	{
		handler: "bundle",
		args: [ACTOR, { app: "mobile" }, requestWith({ [DEVICE_ID_HEADER]: "not-a-uuid", [CLIENT_PLATFORM_HEADER]: "beos", [APP_VERSION_HEADER]: "latest" })],
		calls: "bundle",
		with: [{ app: "mobile", userId: "user-1", tenantId: null, locationId: null, deviceId: null, platform: null, appVersion: null, locale: null }],
	},
	{
		handler: "record",
		args: [ACTOR, { exposures: [] }, requestWith({ [DEVICE_ID_HEADER]: DEVICE_ID })],
		calls: "intake",
		with: [{ userId: "user-1", deviceId: DEVICE_ID }, { exposures: [] }],
	},
]);

/** The callback the stream registers with the catalogue version signal. */
const VersionListenerSchema = z.custom<(version: number) => void>((value) => value instanceof Function);

describe("FeatureFlagsClientController.stream", () => {
	let mounted: Mounted<FeatureFlagsClientController>;

	beforeAll(async () => {
		mounted = await mountWithRecorder(FeatureFlagsClientController, "controller");
	});

	afterAll(async () => {
		await mounted.close();
	});

	it("sends the catalogue's current version on connect", async () => {
		mounted.recorder.reset();
		mounted.recorder.answer("current", { version: 7 });
		mounted.recorder.answerNow("subscribe", (): void => undefined);

		await expect(firstValueFrom(mounted.instance.stream().pipe(take(1)))).resolves.toEqual({ data: { version: 7 } });
	});

	it("sends a frame for every version the signal announces", async () => {
		mounted.recorder.reset();
		mounted.recorder.answer("current", new Promise<object>((): void => undefined));
		mounted.recorder.answerNow("subscribe", (): void => undefined);
		const frame = firstValueFrom(mounted.instance.stream().pipe(take(1)));

		const [[listener] = []] = mounted.recorder.callsTo("subscribe");
		VersionListenerSchema.parse(listener)(8);

		await expect(frame).resolves.toEqual({ data: { version: 8 } });
	});

	it("sends a ping frame every keepalive interval, so proxies keep a quiet stream open", async () => {
		vi.useFakeTimers();
		mounted.recorder.reset();
		mounted.recorder.answer("current", new Promise<object>((): void => undefined));
		mounted.recorder.answerNow("subscribe", (): void => undefined);
		const frame = firstValueFrom(mounted.instance.stream().pipe(take(1)));

		await vi.advanceTimersByTimeAsync(FEATURE_FLAG_STREAM_KEEPALIVE_MS);

		await expect(frame).resolves.toEqual({ type: "ping", data: "" });
		vi.useRealTimers();
	});
});

const METADATA = { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null };

const SIGNED_IN: ActorContext = {
	kind: "user",
	userId: "user-1",
	sessionId: "session-1",
	tenantId: "org-1",
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: METADATA,
};

/** Each kind of caller, and the subject its flag check is for. */
const CALLERS: readonly (readonly [string, ActorContext, FlagCheckSubject])[] = [
	["a signed-in user", SIGNED_IN, { userId: "user-1", tenantId: "org-1", locationId: null }],
	[
		"an API key",
		{ kind: "api_key", apiKeyId: "key-1", tenantId: "org-1", locationId: "location-1", terminalId: null, request: METADATA },
		{ userId: null, tenantId: "org-1", locationId: "location-1" },
	],
	["a signed-out caller", { kind: "anonymous", tenantId: "org-1", request: METADATA }, { userId: null, tenantId: "org-1", locationId: null }],
	["a refresh token's subject", { kind: "token_subject", userId: "user-1", tenantId: null, request: METADATA }, { userId: "user-1", tenantId: null, locationId: null }],
	["background work", systemActor("notifications.inbox", "job", "org-1", "flag probe", "user-1"), { userId: "user-1", tenantId: "org-1", locationId: null }],
];

/** A guard over fakes: the flag answers `on`, every request resolves to `actor`, and each check's subject is kept. */
function guardFor(actor: ActorContext, on: boolean): { guard: FeatureFlagGuard; checks: [FeatureFlagKey, FlagCheckSubject][] } {
	const checks: [FeatureFlagKey, FlagCheckSubject][] = [];
	const guard = new FeatureFlagGuard(
		new Reflector(),
		{
			isOn: (key: FeatureFlagKey, subject: FlagCheckSubject): Promise<boolean> => {
				checks.push([key, subject]);
				return Promise.resolve(on);
			},
		},
		{ fromHttpRequest: (): ActorContext => actor },
	);
	return { guard, checks };
}

@RequireFeatureFlag("customer-tiers")
class GuardedController {
	public handle(): void {}
}

describe("FeatureFlagGuard", () => {
	it.each(CALLERS)("checks the route's flag for %s", async (_caller, actor: ActorContext, subject: FlagCheckSubject) => {
		const { guard, checks } = guardFor(actor, true);

		await expect(guard.canActivate(createHttpContext(testRequest(), { [REQUIRED_FEATURE_FLAG_KEY]: "showcase" }))).resolves.toBe(true);
		expect(checks).toEqual([["showcase", subject]]);
	});

	it("refuses with FEATURE_UNAVAILABLE while the flag is off for the caller", async () => {
		const { guard } = guardFor(SIGNED_IN, false);

		await expect(guard.canActivate(createHttpContext(testRequest(), { [REQUIRED_FEATURE_FLAG_KEY]: "showcase" }))).rejects.toThrow(FeatureUnavailableError);
	});

	it("reads the flag a whole controller requires", async () => {
		const { guard, checks } = guardFor(SIGNED_IN, true);
		const context = new ExecutionContextHost([testRequest(), {}, (): void => undefined], GuardedController, handlerOf(GuardedController.prototype, "handle"));

		await expect(guard.canActivate(context)).resolves.toBe(true);
		expect(checks.map(([key]) => key)).toEqual(["customer-tiers"]);
	});

	it("lets a route that requires no flag (or names no declared one) through without a check", async () => {
		const { guard, checks } = guardFor(SIGNED_IN, false);

		await expect(guard.canActivate(createHttpContext(testRequest()))).resolves.toBe(true);
		await expect(guard.canActivate(createHttpContext(testRequest(), { [REQUIRED_FEATURE_FLAG_KEY]: "no-such-flag" }))).resolves.toBe(true);
		expect(checks).toEqual([]);
	});

	it("RequireFeatureFlag names the flag and puts the guard on the route", () => {
		expect(Reflect.getMetadata(REQUIRED_FEATURE_FLAG_KEY, GuardedController)).toBe("customer-tiers");
		expect(Reflect.getMetadata(GUARDS_METADATA, GuardedController)).toEqual([FeatureFlagGuard]);
	});
});
