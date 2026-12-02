import { epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import {
	AllDeviceSessionsSignedOut,
	DeviceSessionRotated,
	DeviceSessionSignedOut,
	DeviceSessionsRevoked,
	ImpersonationStarted,
	ImpersonationStopped,
	RefreshTokenReuseDetected,
} from "../../../domain/events/identity.events";
import { IdentityIntegrationEventsMapper } from "../identity-integration-events.mapper";

const STARTED = epochMs(1_800_000_000_000);
const OCCURRED = epochMs(1_800_000_000_250);
const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const mapper = new IdentityIntegrationEventsMapper();

describe("IdentityIntegrationEventsMapper", () => {
	it("maps the session events to session.action payloads with the action's duration", () => {
		expect(mapper.map(new DeviceSessionRotated(USER, "s-1", STARTED, OCCURRED))).toEqual({
			type: "session.action",
			payload: { action: "refresh", userId: USER, status: "succeeded", error: null, durationMs: 250 },
		});
		expect(mapper.map(new RefreshTokenReuseDetected(USER, "s-1", STARTED, OCCURRED))).toMatchObject({ payload: { status: "failed", error: "TOKEN_THEFT_DETECTED" } });
		expect(mapper.map(new DeviceSessionSignedOut(USER, "s-1", "revoke-device", STARTED, OCCURRED))).toMatchObject({ payload: { action: "revoke-device" } });
		expect(mapper.map(new AllDeviceSessionsSignedOut(USER, OCCURRED, STARTED))).toMatchObject({ payload: { action: "logout-all", durationMs: 0 } });
	});

	it("maps the impersonation events to impersonation.action payloads", () => {
		expect(mapper.map(new ImpersonationStarted(ADMIN, USER, "imp-1", STARTED, OCCURRED))).toEqual({
			type: "impersonation.action",
			payload: { action: "start", superAdminId: ADMIN, targetUserId: USER, status: "succeeded", error: null, durationMs: 250 },
		});
		expect(mapper.map(new ImpersonationStopped(ADMIN, USER, "imp-1", STARTED, OCCURRED))).toMatchObject({ payload: { action: "stop" } });
	});

	it("maps nothing for an event with no integration payload", () => {
		expect(mapper.map(new DeviceSessionsRevoked([USER], "account_erasure", OCCURRED))).toBeNull();
	});
});
