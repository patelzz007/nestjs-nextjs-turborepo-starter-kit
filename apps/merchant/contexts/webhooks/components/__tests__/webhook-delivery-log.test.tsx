// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { epochMs, WebhookDeliverySummarySchema, type WebhookDeliverySummary } from "@workspace/shared";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WebhookDeliveryLog, type WebhookDeliveryLogProps } from "@/contexts/webhooks/components/webhook-delivery-log";
import { busyRegionAnnouncements } from "@/testing/skeleton";

const NOW = 1_790_812_800_000;
const ENDPOINT_URL = "https://hooks.acme.example/rewardhub";

function delivery(fields: Partial<WebhookDeliverySummary>): WebhookDeliverySummary {
	return WebhookDeliverySummarySchema.parse({
		id: "0193f2c4-0000-7000-8000-0000000000d1",
		endpointId: "0193f2c4-0000-7000-8000-0000000000e1",
		endpointUrl: ENDPOINT_URL,
		eventId: "0193f2c4-0000-7000-8000-0000000000f1",
		eventType: "sale.completed",
		status: "SUCCEEDED",
		attempts: 1,
		nextAttemptAt: null,
		lastAttemptAt: NOW,
		lastStatusCode: 200,
		lastError: null,
		lastDurationMs: 120,
		deliveredAt: NOW,
		createdAt: NOW,
		...fields,
	});
}

const BASE: WebhookDeliveryLogProps = {
	deliveries: [],
	isLoading: false,
	isError: false,
	onRetry: vi.fn(),
	showEndpoint: false,
	redeliveringId: null,
	onRedeliver: null,
	redeliverError: null,
};

function renderLog(props: Partial<WebhookDeliveryLogProps>): void {
	render(
		<ClientTestProviders>
			<WebhookDeliveryLog {...BASE} {...props} />
		</ClientTestProviders>,
	);
}

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("WebhookDeliveryLog", () => {
	it("draws placeholder rows while the log loads", () => {
		renderLog({ isLoading: true });

		expect(busyRegionAnnouncements()).toEqual(["Loading deliveries…"]);
	});

	it("offers a retry when the log fails to load", () => {
		const onRetry = vi.fn<() => void>();
		renderLog({ isError: true, onRetry });

		fireEvent.click(screen.getByRole("button", { name: "Try again" }));

		expect(screen.getByText("Couldn't load deliveries")).toBeTruthy();
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	it("says when nothing was sent yet", () => {
		renderLog({});

		expect(screen.getByText("No deliveries yet")).toBeTruthy();
	});

	it("names the endpoint, the retries so far and when the next try runs for a failing delivery", () => {
		renderLog({
			showEndpoint: true,
			deliveries: [delivery({ status: "FAILED", attempts: 3, lastStatusCode: null, nextAttemptAt: epochMs(NOW), lastError: "connect ECONNREFUSED", deliveredAt: null })],
		});

		expect(screen.getByText(ENDPOINT_URL)).toBeTruthy();
		expect(screen.getByText(/3 attempts, last: no answer/u)).toBeTruthy();
		expect(screen.getByText(/next try/u)).toBeTruthy();
		expect(screen.getByText("connect ECONNREFUSED")).toBeTruthy();
		// A delivery still being retried cannot be sent again by hand.
		expect(screen.queryByRole("button", { name: "Send sale.completed again" })).toBeNull();
	});

	it("leaves the endpoint out on one endpoint's log, and reads a queued delivery as not sent", () => {
		renderLog({ deliveries: [delivery({ status: "PENDING", attempts: 0, lastAttemptAt: null, lastStatusCode: null, lastDurationMs: null, deliveredAt: null })] });

		expect(screen.queryByText(ENDPOINT_URL)).toBeNull();
		expect(screen.getByText("Not sent yet")).toBeTruthy();
	});

	it("sends a finished delivery again, and shows the one in flight as sending", () => {
		const onRedeliver = vi.fn<(sent: WebhookDeliverySummary) => void>();
		const sent = delivery({});
		renderLog({ deliveries: [sent], onRedeliver });

		const button = screen.getByRole("button", { name: "Send sale.completed again" });
		expect(button.textContent).toContain("Send again");
		expect(screen.getByText("1 attempt, last: HTTP 200")).toBeTruthy();
		fireEvent.click(button);
		expect(onRedeliver).toHaveBeenCalledWith(sent);

		cleanup();
		renderLog({ deliveries: [sent], onRedeliver, redeliveringId: sent.id, redeliverError: "Could not send it again." });

		expect(screen.getByRole("button", { name: "Send sale.completed again" }).textContent).toContain("Sending…");
		expect(screen.getByRole("alert").textContent).toBe("Could not send it again.");
	});
});
