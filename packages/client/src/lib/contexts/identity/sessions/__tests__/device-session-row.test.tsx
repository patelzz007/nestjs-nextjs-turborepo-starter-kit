// @vitest-environment jsdom
// One signed-in device: what it shows when the API knew little about it, and its revoke action.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { epochMs, PLATFORM_DISPLAY_REGION, type Session } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DeviceSessionRow } from "../device-session-row";
import { SIGNED_IN_DEVICES_LABELS } from "../signed-in-devices-labels";

const SIGNED_IN_AT_MS = Date.UTC(2026, 9, 1, 9);

/** A session the API knew almost nothing about. */
const BARE: Session = {
	id: "4b0a6f0e-8c1e-4d47-9a51-0d3f3f9b2c11",
	label: "Unknown device",
	isCurrent: false,
	clientType: null,
	browserName: null,
	browserVersion: null,
	osName: null,
	osVersion: null,
	deviceType: null,
	deviceModel: null,
	deviceName: null,
	appVersion: null,
	signInMethod: null,
	ipAddress: null,
	lastIpAddress: null,
	location: null,
	createdAt: epochMs(SIGNED_IN_AT_MS),
	lastActiveAt: epochMs(SIGNED_IN_AT_MS),
	expiresAt: epochMs(SIGNED_IN_AT_MS),
};

function renderRow(session: Session, onRevokeRequest?: (session: Session) => void): void {
	render(
		<UiKitTestProviders>
			<ul>
				<DeviceSessionRow session={session} labels={SIGNED_IN_DEVICES_LABELS} region={PLATFORM_DISPLAY_REGION} onRevokeRequest={onRevokeRequest} />
			</ul>
		</UiKitTestProviders>,
	);
}

afterEach((): void => {
	cleanup();
});

describe("DeviceSessionRow", () => {
	it("shows only what is known about a device, and an unknown app", () => {
		renderRow(BARE);

		expect(screen.getByText(SIGNED_IN_DEVICES_LABELS.unknownClientType)).toBeTruthy();
		expect(screen.queryByText(`${SIGNED_IN_DEVICES_LABELS.fields.ipAddress}:`)).toBeNull();
		expect(screen.queryByText(`${SIGNED_IN_DEVICES_LABELS.fields.location}:`)).toBeNull();
		expect(screen.queryByRole("button")).toBeNull();
	});

	it("names a browser without its version, and a location without the parts nobody knew", () => {
		renderRow({ ...BARE, clientType: "web", browserName: "Firefox", browserVersion: "", osName: "Linux", location: { country: "MY", region: null, city: "Ipoh" } });

		expect(screen.getByText(SIGNED_IN_DEVICES_LABELS.platform("Firefox", "Linux"))).toBeTruthy();
		expect(screen.getByText("Ipoh, MY")).toBeTruthy();
	});

	it("revokes another device's session on request", () => {
		const onRevokeRequest = vi.fn<(session: Session) => void>();
		renderRow({ ...BARE, label: "Old laptop" }, onRevokeRequest);

		fireEvent.click(screen.getByRole("button", { name: SIGNED_IN_DEVICES_LABELS.revokeDevice("Old laptop") }));

		expect(onRevokeRequest).toHaveBeenCalledWith(expect.objectContaining({ label: "Old laptop" }));
	});
});
