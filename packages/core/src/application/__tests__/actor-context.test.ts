import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
	actingInTenant,
	actingUserId,
	defineActorContext,
	RequestMetadataSchema,
	SystemOriginSchema,
	type ActorContext,
	type ActorContextModel,
	type UserActorContext,
} from "../actor-context";

/** A product's system-operation catalogue, as small as a test needs. */
const OperationSchema = z.enum(["outbox.publish", "reports.nightly"]);
type Operation = z.output<typeof OperationSchema>;

const MODEL: ActorContextModel<Operation> = defineActorContext(OperationSchema);

const REQUEST = { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null };

const USER: UserActorContext = {
	kind: "user",
	userId: "user-1",
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: REQUEST,
};

describe("defineActorContext", () => {
	it("builds a validated system actor for an operation in the catalogue", () => {
		expect(MODEL.systemActor("reports.nightly", "cron", "org-1", "Nightly report", null)).toEqual({
			kind: "system",
			operation: "reports.nightly",
			origin: "cron",
			tenantId: "org-1",
			actorUserId: null,
			reason: "Nightly report",
		});
	});

	it("refuses an operation outside the catalogue, an unknown origin and a blank reason", () => {
		const system = { kind: "system", operation: "outbox.publish", origin: "job", tenantId: null, actorUserId: null, reason: "Publish" };

		expect(MODEL.systemActorSchema.safeParse(system).success).toBe(true);
		expect(MODEL.systemActorSchema.safeParse({ ...system, operation: "not.registered" }).success).toBe(false);
		expect(MODEL.actorContextSchema.safeParse({ ...system, origin: "websocket" }).success).toBe(false);
		expect(() => MODEL.systemActor("outbox.publish", "job", null, "", null)).toThrow();
	});

	it("validates every kind of actor", () => {
		const actors: ActorContext<Operation>[] = [
			USER,
			{ kind: "api_key", apiKeyId: "key-1", tenantId: "org-1", locationId: null, terminalId: "till-1", request: REQUEST },
			{ kind: "anonymous", tenantId: null, request: REQUEST },
			{ kind: "token_subject", userId: "user-2", tenantId: null, request: REQUEST },
			MODEL.systemActor("outbox.publish", "consumer", null, "Publish", "user-3"),
		];

		expect(actors.map((actor) => MODEL.actorContextSchema.parse(actor))).toEqual(actors);
		expect(MODEL.actorContextSchema.safeParse({ ...USER, accessScope: "platform" }).success).toBe(false);
		expect(MODEL.actorContextSchema.safeParse({ kind: "robot", tenantId: null, request: REQUEST }).success).toBe(false);
	});
});

describe("actingUserId", () => {
	it("names the user a session or a verified refresh token belongs to, and the person background work acts for", () => {
		expect(actingUserId(USER)).toBe("user-1");
		expect(actingUserId({ kind: "token_subject", userId: "user-2", tenantId: null, request: REQUEST })).toBe("user-2");
		expect(actingUserId(MODEL.systemActor("outbox.publish", "job", null, "For a person", "user-3"))).toBe("user-3");
	});

	it("names no one for an API key, an anonymous caller or background work with no person", () => {
		expect(actingUserId({ kind: "api_key", apiKeyId: "key-1", tenantId: "org-1", locationId: null, terminalId: null, request: REQUEST })).toBeNull();
		expect(actingUserId({ kind: "anonymous", tenantId: null, request: REQUEST })).toBeNull();
		expect(actingUserId(MODEL.systemActor("outbox.publish", "cron", null, "For no one", null))).toBeNull();
	});
});

describe("actingInTenant", () => {
	it("re-binds a signed-in user to the verified tenant without changing the original", () => {
		expect(actingInTenant(USER, "org-1")).toEqual({ ...USER, tenantId: "org-1" });
		expect(USER.tenantId).toBeNull();
	});

	it("returns every other actor unchanged", () => {
		const key: ActorContext = { kind: "api_key", apiKeyId: "key-1", tenantId: "org-9", locationId: null, terminalId: null, request: REQUEST };

		expect(actingInTenant(key, "org-1")).toBe(key);
	});
});

describe("request metadata and origins", () => {
	it("accepts the request metadata audit rows copy and the five origins", () => {
		expect(RequestMetadataSchema.parse(REQUEST)).toEqual(REQUEST);
		expect(SystemOriginSchema.options).toEqual(["job", "cron", "cli", "bootstrap", "consumer"]);
	});
});
