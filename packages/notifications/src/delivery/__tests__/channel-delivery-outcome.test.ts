import { describe, expect, it } from "vitest";

import type { ChannelSendResult } from "@kit/core";

import { channelDeliveryOutcome } from "../channel-delivery-outcome";

const MAX_ATTEMPTS = 5;

describe("channelDeliveryOutcome", () => {
	it("records what the provider accepted, with its message id", () => {
		expect(channelDeliveryOutcome({ kind: "sent", providerMessageId: "SM123" }, 1, MAX_ATTEMPTS)).toEqual({ kind: "sent", providerMessageId: "SM123" });
	});

	it("reads a switched-off channel as nothing attempted", () => {
		expect(channelDeliveryOutcome({ kind: "disabled" }, 1, MAX_ATTEMPTS)).toEqual({ kind: "provider-disabled" });
	});

	it("passes on a dead destination so the product stops sending there", () => {
		expect(channelDeliveryOutcome({ kind: "invalid-destination", error: "Unregistered" }, 1, MAX_ATTEMPTS)).toEqual({ kind: "invalid-destination", error: "Unregistered" });
	});

	it("retries a passing failure while attempts remain, and fails it on the last one", () => {
		const passing: ChannelSendResult = { kind: "failed", retryable: true, error: "503" };
		expect(channelDeliveryOutcome(passing, MAX_ATTEMPTS - 1, MAX_ATTEMPTS)).toEqual({ kind: "retry", error: "503" });
		expect(channelDeliveryOutcome(passing, MAX_ATTEMPTS, MAX_ATTEMPTS)).toEqual({ kind: "failed", error: "503" });
	});

	it("never retries a permanent failure", () => {
		expect(channelDeliveryOutcome({ kind: "failed", retryable: false, error: "400" }, 1, MAX_ATTEMPTS)).toEqual({ kind: "failed", error: "400" });
	});
});
