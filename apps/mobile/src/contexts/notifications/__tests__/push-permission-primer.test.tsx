import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Linking } from "react-native";

import { PUSH_PRIMER_COPY } from "../labels";
import { PushPermissionPrimer } from "../push-permission-primer";
import type { PushRegistration } from "../use-push-registration";

function registrationOf(overrides: Partial<PushRegistration>): PushRegistration {
	return { permission: "undetermined", outcome: null, busy: false, enable: jest.fn(), ...overrides };
}

describe("PushPermissionPrimer", () => {
	it("explains before asking, asks on the person's word, and steps aside on Not now", async () => {
		const enable = jest.fn();
		await render(<PushPermissionPrimer registration={registrationOf({ enable })} />);

		await fireEvent.press(screen.getByRole("button", { name: PUSH_PRIMER_COPY.allow }));
		expect(enable).toHaveBeenCalledTimes(1);

		await fireEvent.press(screen.getByRole("button", { name: PUSH_PRIMER_COPY.notNow }));
		expect(screen.queryByText(PUSH_PRIMER_COPY.title)).toBeNull();
	});

	it("sends a person who blocked notifications to the phone's settings", async () => {
		const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
		await render(<PushPermissionPrimer registration={registrationOf({ permission: "denied" })} />);

		expect(screen.getByText(PUSH_PRIMER_COPY.blocked)).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: PUSH_PRIMER_COPY.openSettings }));
		expect(openSettings).toHaveBeenCalledTimes(1);
	});

	it("says how registering went, and shows nothing while the permission is read or once it is granted", async () => {
		const { rerender } = await render(<PushPermissionPrimer registration={registrationOf({ outcome: { kind: "registered" } })} />);
		expect(screen.getByText(PUSH_PRIMER_COPY.registered)).toBeOnTheScreen();

		await rerender(<PushPermissionPrimer registration={registrationOf({ outcome: { kind: "unavailable" } })} />);
		expect(screen.getByText(PUSH_PRIMER_COPY.unavailable)).toBeOnTheScreen();

		await rerender(<PushPermissionPrimer registration={registrationOf({ permission: null })} />);
		expect(screen.toJSON()).toBeNull();

		await rerender(<PushPermissionPrimer registration={registrationOf({ permission: "granted", outcome: { kind: "denied" } })} />);
		expect(screen.toJSON()).toBeNull();
	});
});
