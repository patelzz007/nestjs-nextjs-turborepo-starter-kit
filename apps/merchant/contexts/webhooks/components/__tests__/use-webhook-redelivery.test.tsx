// @vitest-environment jsdom
// "Send again" for a settled delivery: one in flight at a time, its failure in the merchant's words.
import { act, renderHook } from "@testing-library/react";
import { epochMs, WebhookDeliverySummarySchema, type WebhookDeliverySummary } from "@workspace/shared";
import { describe, expect, it, vi } from "vitest";

const NOW = epochMs(1_790_000_000_000);

function webhookDeliveryFixture(): WebhookDeliverySummary {
	return WebhookDeliverySummarySchema.parse({
		id: "0193f2c4-0000-7000-8000-0000000000d1",
		endpointId: "0193f2c4-0000-7000-8000-0000000000e1",
		endpointUrl: "https://pos.example.com/hooks",
		eventId: "0193f2c4-0000-7000-8000-0000000000f1",
		eventType: "sale.completed",
		status: "FAILED",
		attempts: 3,
		nextAttemptAt: null,
		lastAttemptAt: NOW,
		lastStatusCode: 500,
		lastError: "Internal Server Error",
		lastDurationMs: 120,
		deliveredAt: null,
		createdAt: NOW,
	});
}

interface MutationOptions {
	readonly onSettled: () => void;
}

const mutation = vi.hoisted((): { error: Error | null; settle: (() => void) | null; readonly mutate: (input: object) => void } => ({
	error: null,
	settle: null,
	mutate: vi.fn<(input: object) => void>(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: {
				webhooks: {
					redeliver: {
						useMutation: (options: MutationOptions): object => {
							mutation.settle = options.onSettled;
							return { mutate: mutation.mutate, error: mutation.error };
						},
					},
				},
			},
		},
	}),
}));

const { useWebhookRedelivery } = await import("@/contexts/webhooks/components/use-webhook-redelivery");

describe("useWebhookRedelivery", () => {
	it("marks the delivery being sent again, then frees it and refreshes the log once settled", () => {
		const onDone = vi.fn<() => void>();
		const delivery = webhookDeliveryFixture();
		const { result } = renderHook(() => useWebhookRedelivery("acme", onDone));

		act(() => {
			result.current.redeliver(delivery);
		});
		expect(mutation.mutate).toHaveBeenCalledWith({ tenantSlug: "acme", deliveryId: delivery.id });
		expect(result.current.redeliveringId).toBe(delivery.id);

		act(() => {
			mutation.settle?.();
		});
		expect(result.current.redeliveringId).toBeNull();
		expect(onDone).toHaveBeenCalledTimes(1);
		expect(result.current.error).toBeNull();
	});

	it("says a failed resend could not be sent, never the raw transport error", () => {
		mutation.error = new Error("socket hang up");
		const { result } = renderHook(() => useWebhookRedelivery("acme", vi.fn<() => void>()));

		expect(result.current.error).not.toBeNull();
		expect(result.current.error).not.toContain("socket hang up");
		mutation.error = null;
	});
});
