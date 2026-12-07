import { describe, expect, it } from "vitest";
import { z } from "zod";

import { FlowTracking, FlowTrackingError, type FlowOutcome, type FlowRecorder } from "../flow-tracking";
import { principalUserId, resolveRequestPrincipal, scopeTenantId, type PrincipalModel } from "../principal";

interface User {
	readonly sub: string;
	readonly sid: string;
}
interface Subject {
	readonly sub: string;
}
interface ApiKey {
	readonly id: string;
	readonly tenantId: string;
}

const MODEL: PrincipalModel<User, Subject, "tenant"> = {
	isUser: (payload: User | Subject): payload is User => "sid" in payload,
	accessScopeOf: (): "tenant" => "tenant",
};

describe("resolveRequestPrincipal", () => {
	const key: ApiKey = { id: "k1", tenantId: "t-key" };

	it("puts a verified API key first, then a user, then a refresh-token subject, then nobody", () => {
		expect(resolveRequestPrincipal({ apiKey: key, user: { sub: "u1", sid: "s1" }, requestTenantId: "t1" }, MODEL)).toEqual({
			principal: { kind: "api_key", apiKey: key },
			tenantId: "t1",
		});
		expect(resolveRequestPrincipal({ apiKey: undefined, user: { sub: "u1", sid: "s1" }, requestTenantId: undefined }, MODEL)).toEqual({
			principal: { kind: "user", user: { sub: "u1", sid: "s1" }, accessScope: "tenant" },
			tenantId: null,
		});
		expect(resolveRequestPrincipal({ apiKey: undefined, user: { sub: "u2" }, requestTenantId: undefined }, MODEL).principal).toEqual({ kind: "token_subject", userId: "u2" });
		expect(resolveRequestPrincipal({ apiKey: undefined, user: undefined, requestTenantId: undefined }, MODEL).principal).toEqual({ kind: "anonymous" });
	});

	it("names the person behind a decision and the tenant its scope belongs to", () => {
		const userId = (user: User): string => user.sub;
		const keyTenant = (apiKey: ApiKey): string => apiKey.tenantId;
		const asUser = resolveRequestPrincipal<ApiKey, User, Subject, "tenant">({ apiKey: undefined, user: { sub: "u1", sid: "s1" }, requestTenantId: "t1" }, MODEL);
		const asSubject = resolveRequestPrincipal<ApiKey, User, Subject, "tenant">({ apiKey: undefined, user: { sub: "u2" }, requestTenantId: undefined }, MODEL);
		const asKey = resolveRequestPrincipal({ apiKey: key, user: undefined, requestTenantId: "t1" }, MODEL);

		expect([principalUserId(asUser, userId), principalUserId(asSubject, userId), principalUserId(asKey, userId)]).toEqual(["u1", "u2", null]);
		expect([scopeTenantId(asUser, keyTenant), scopeTenantId(asKey, keyTenant)]).toEqual(["t1", "t-key"]);
	});
});

type Flow = "sign-in" | "change-password";
type Code = "INVALID_CREDENTIALS" | "INTERNAL_ERROR";

/** A recorder that keeps every outcome. */
class MemoryRecorder implements FlowRecorder<Flow, Code> {
	public readonly outcomes: FlowOutcome<Flow, Code>[] = [];

	/** Keeps one outcome. */
	public recordFlow(outcome: FlowOutcome<Flow, Code>): Promise<void> {
		this.outcomes.push(outcome);
		return Promise.resolve();
	}
}

/** A host that may carry a recorder. */
interface Host {
	readonly recorder?: MemoryRecorder | undefined;
}

const FLOWS = new FlowTracking<Flow, Code>({
	recorderOf: (host: Host): MemoryRecorder | undefined => host.recorder,
	errorCodeOf: (caught): Code => (caught instanceof Error && caught.message === "bad password" ? "INVALID_CREDENTIALS" : "INTERNAL_ERROR"),
});

/** Signs a user in, failing with the given error (a method body, decorated by hand below: no decorator transform here). */
async function signIn(this: Host, userId: string, clientType: string, failure: Error | null): Promise<string> {
	FLOWS.identifySubject(userId);
	await Promise.resolve();
	if (failure !== null) {
		throw failure;
	}
	return `session-of-${userId}`;
}

Reflect.defineMetadata("route:path", "/sign-in", signIn);
const SIGN_IN = FLOWS.track({ flow: "sign-in", clientType: (_userId, clientType) => (clientType === "none" ? undefined : z.string().parse(clientType)) })({}, "signIn", {
	value: signIn,
}).value;

/** Calls the tracked sign-in on a host. */
function trackedSignIn(host: Host, userId: string, clientType: string, failure: Error | null): Promise<string> | undefined {
	return SIGN_IN?.call(host, userId, clientType, failure);
}

describe("FlowTracking", () => {
	it("records a success with the identified user, the client type and a duration, and keeps the method's metadata and name", async () => {
		const recorder = new MemoryRecorder();
		await expect(trackedSignIn({ recorder }, "u1", "web", null)).resolves.toBe("session-of-u1");

		expect(recorder.outcomes).toEqual([
			{ flow: "sign-in", userId: "u1", clientType: "web", status: "succeeded", error: null, durationMs: recorder.outcomes.at(0)?.durationMs },
		]);
		expect(SIGN_IN === undefined ? null : Reflect.getOwnMetadata("route:path", SIGN_IN)).toBe("/sign-in");
		expect(SIGN_IN?.name).toBe("signIn");
	});

	it("records a failure with its stable code, then rethrows it", async () => {
		const recorder = new MemoryRecorder();

		await expect(trackedSignIn({ recorder }, "u1", "none", new Error("bad password"))).rejects.toThrow("bad password");
		await expect(trackedSignIn({ recorder }, "u2", "web", new Error("boom"))).rejects.toThrow("boom");
		expect(recorder.outcomes.map((outcome) => [outcome.userId, outcome.clientType, outcome.status, outcome.error])).toEqual([
			["u1", null, "failed", "INVALID_CREDENTIALS"],
			["u2", "web", "failed", "INTERNAL_ERROR"],
		]);
	});

	it("leaves the client type null when the flow does not read one", async () => {
		const recorder = new MemoryRecorder();
		const plain = FLOWS.track({ flow: "change-password" });
		const method = {
			value: function (this: object): Promise<string> {
				return Promise.resolve("ok");
			},
		};
		const wrapped = plain({}, "changePassword", method).value;

		await expect(wrapped?.call({ recorder })).resolves.toBe("ok");
		expect(recorder.outcomes.at(0)?.clientType).toBeNull();
		expect(recorder.outcomes.at(0)?.userId).toBeNull();
	});

	it("refuses a host without a recorder, a call outside a tracked method, and a non-method", async () => {
		await expect(trackedSignIn({}, "u1", "web", null)).rejects.toThrow(new FlowTrackingError('@track("sign-in") on signIn: the host has no flow recorder'));
		expect(() => {
			FLOWS.identifySubject("u1");
		}).toThrow("identifySubject() must be called inside a @track method");
		expect(() => FLOWS.track({ flow: "sign-in" })({}, "field", {})).toThrow("@track can only decorate async methods (field)");
		const labelled = new FlowTracking<Flow, Code>({ recorderOf: (): undefined => undefined, errorCodeOf: (): Code => "INTERNAL_ERROR", label: "TrackAuthFlow" });
		expect(() => labelled.track({ flow: "sign-in" })({}, "field", {})).toThrow("TrackAuthFlow can only decorate async methods (field)");
		expect(new FlowTrackingError("x").name).toBe("FlowTrackingError");
	});
});
