import { epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { EmailRequested } from "../events/email-requested.event";

describe("EmailRequested", () => {
	it("names its log row and outbox row, under the notifications event name", () => {
		const occurredAt = epochMs(1_792_368_000_000);
		const event = new EmailRequested(occurredAt, "log-1", "outbox-1");

		expect(event).toMatchObject({ eventName: "notifications.EmailRequested", occurredAt, emailLogId: "log-1", outboxEventId: "outbox-1" });
	});
});
