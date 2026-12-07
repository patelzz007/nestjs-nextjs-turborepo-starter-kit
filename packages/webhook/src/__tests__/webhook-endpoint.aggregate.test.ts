import { epochMs } from "@kit/core/contracts";
import { describe, expect, it } from "vitest";

import { WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD, WebhookEndpoint, type WebhookEventCatalogue } from "../outbound/webhook-endpoint.aggregate";
import { WebhookEndpointNotFoundError } from "../outbound/webhooks.errors";

const NOW = epochMs(1_790_000_000_000);
const LATER = epochMs(NOW + 60_000);

type EventType = "claim.created" | "reward.published" | "sale.completed";

/** A catalogue that keeps the list as given, refusing an empty one. */
const CATALOGUE: WebhookEventCatalogue<EventType> = {
	subscribedTypes: (types: readonly EventType[]): readonly EventType[] => {
		if (types.length === 0) {
			throw new Error("Choose at least one event");
		}
		return [...types];
	},
	testType: "webhook.test",
};

function endpoint(): WebhookEndpoint<EventType> {
	return WebhookEndpoint.register<EventType>(
		{
			id: "ep-1",
			tenantId: "t-1",
			url: "https://hooks.example.com/in",
			description: "Orders",
			eventTypes: ["claim.created", "reward.published"],
			secret: { ciphertext: "secret-1", hint: "…ab12" },
			createdByUserId: "u-1",
		},
		NOW,
		CATALOGUE,
	);
}

describe("WebhookEndpoint", () => {
	it("registers active, as a change to save", () => {
		const registered = endpoint();

		expect(registered.isActive).toBe(true);
		expect(registered.isChanged).toBe(true);
		expect(registered.id).toBe("ep-1");
		expect(WebhookEndpoint.restore(registered.snapshot, CATALOGUE).isChanged).toBe(false);
	});

	it("checks the subscribed types against the catalogue, on registration and on a change", () => {
		const live = endpoint();

		expect((): void => {
			live.changeDetails({ eventTypes: [] }, NOW);
		}).toThrow("Choose at least one event");
	});

	it("receives the events it subscribed to and every test event, only while active", () => {
		const live = endpoint();
		expect(live.receives("claim.created")).toBe(true);
		expect(live.receives("webhook.test")).toBe(true);
		expect(live.receives("sale.completed")).toBe(false);

		live.disable(NOW);
		expect(live.receives("claim.created")).toBe(false);
	});

	it("signs with the previous secret too until it expires", () => {
		const rotated = endpoint();
		rotated.rotateSecret({ ciphertext: "secret-2", hint: "…cd34" }, LATER, NOW);

		expect(rotated.signingSecretCiphertexts(NOW)).toEqual(["secret-2", "secret-1"]);
		expect(rotated.signingSecretCiphertexts(LATER)).toEqual(["secret-2"]);

		const replaced = endpoint();
		replaced.rotateSecret({ ciphertext: "secret-2", hint: "…cd34" }, null, NOW);
		expect(replaced.signingSecretCiphertexts(NOW)).toEqual(["secret-2"]);
	});

	it("changes only what differs, and reports when nothing did", () => {
		const changing = endpoint();
		expect(changing.changeDetails({}, NOW)).toBe(false);
		expect(changing.changeDetails({ url: "https://hooks.example.com/in", eventTypes: ["claim.created", "reward.published"] }, NOW)).toBe(false);

		expect(changing.changeDetails({ description: "Orders and rewards" }, LATER)).toBe(true);
		expect(changing.snapshot.description).toBe("Orders and rewards");
		expect(changing.snapshot.updatedAt).toBe(LATER);
		expect(changing.changeDetails({ eventTypes: ["claim.created"] }, LATER)).toBe(true);
		expect(changing.changeDetails({ url: "https://hooks.example.com/v2" }, LATER)).toBe(true);
	});

	it("is enabled and disabled once each, by hand", () => {
		const toggled = endpoint();
		expect(toggled.enable(NOW)).toBe(false);
		expect(toggled.disable(NOW)).toBe(true);
		expect(toggled.snapshot.disabledReason).toBe("MANUAL");
		expect(toggled.disable(NOW)).toBe(false);
		expect(toggled.enable(LATER)).toBe(true);
		expect(toggled.snapshot.disabledReason).toBeNull();
	});

	it("refuses every change once removed", () => {
		const removed = endpoint();
		removed.remove(NOW);

		expect(removed.isActive).toBe(false);
		expect(removed.receives("webhook.test")).toBe(false);
		expect((): void => {
			removed.enable(NOW);
		}).toThrow(WebhookEndpointNotFoundError);
	});

	it("turns itself off after the threshold of dead deliveries in a row, and a success resets the count", () => {
		const failing = endpoint();
		failing.recordDeliveryDead(NOW);
		failing.recordDeliverySucceeded(NOW);
		expect(failing.snapshot.consecutiveFailures).toBe(0);

		for (let attempt = 1; attempt < WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD; attempt += 1) {
			failing.recordDeliveryDead(NOW);
		}
		expect(failing.isActive).toBe(true);
		failing.recordDeliveryDead(LATER);

		expect(failing.snapshot).toMatchObject({ status: "DISABLED", disabledReason: "FAILING", consecutiveFailures: WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD });
		expect(failing.pullEvents()).toEqual([expect.objectContaining({ endpointId: "ep-1", consecutiveFailures: WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD })]);

		failing.recordDeliveryDead(LATER);
		expect(failing.pullEvents()).toEqual([]);
	});
});
