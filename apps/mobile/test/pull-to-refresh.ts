// Pull to refresh under Jest: the scroll view's RefreshControl renders as its own host element
// (RCTRefreshControl) beside the content, so no query by role or label reaches it. The person's pull
// is its `refresh` event, fired on the one inside the screen named `screenTestID`.

import { fireEvent, screen } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";

/** React Native's host element for a scroll view's RefreshControl. */
const REFRESH_CONTROL_HOST = "RCTRefreshControl";

/** Pulls the screen named `screenTestID` down to refresh it. */
export async function pullToRefresh(screenTestID: string): Promise<void> {
	const controls = screen.getByTestId(screenTestID).queryAll((instance: TestInstance): boolean => instance.type === REFRESH_CONTROL_HOST);
	const [control] = controls;
	if (control === undefined || controls.length > 1) {
		throw new Error(`Expected one refresh control in "${screenTestID}", found ${String(controls.length)}.`);
	}
	await fireEvent(control, "refresh");
}
