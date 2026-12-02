import { describe, expect, it } from "vitest";

import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import { BACKGROUND_AUDIT_ORIGIN } from "../../../domain/value-objects/audit-origin.value-object";
import { anonymousActor, userActor } from "../../__tests__/fakes/identity.fakes";
import { auditOriginOf } from "../audit-origin";

describe("auditOriginOf", () => {
	it("copies the request of a user, naming the administrator behind an impersonation", () => {
		const origin = auditOriginOf(userActor("user-1", { impersonatorUserId: "admin-1" }));

		expect(origin.impersonatorId).toBe("admin-1");
		expect(origin.correlationId).not.toBeNull();
	});

	it("copies the request of a caller who is not a user, with nobody impersonating", () => {
		const actor: ActorContext = {
			kind: "anonymous",
			tenantId: null,
			request: { requestId: "req-9", ip: "198.51.100.9", userAgent: "curl", deviceLabel: null, endpoint: null },
		};

		expect(auditOriginOf(actor)).toEqual({ correlationId: "req-9", ipAddress: "198.51.100.9", userAgent: "curl", impersonatorId: null });
		expect(auditOriginOf(anonymousActor()).impersonatorId).toBeNull();
	});

	it("answers the background origin for system work", () => {
		expect(auditOriginOf(systemActor("maintenance.mfa_recovery_unlock", "cron", null, "unlock", null))).toBe(BACKGROUND_AUDIT_ORIGIN);
	});
});
