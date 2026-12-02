// @vitest-environment jsdom
// The range picker before anything is picked. A preset the options do not list shows its raw value. Custom days not
// yet picked show the "pick days" prompt, and the first day clicked reports a start with no end yet.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import { AnalyticsRangePicker, type CustomDays, type PickerOption } from "../analytics-range-picker";

type Preset = "last7Days" | "custom" | "legacy";
type Interval = "day";

const PRESETS: readonly PickerOption<Preset>[] = [
	{ value: "last7Days", label: "Last 7 days" },
	{ value: "custom", label: "Custom" },
];
const INTERVALS: readonly PickerOption<Interval>[] = [{ value: "day", label: "Day" }];
const LABELS = UI_KIT_LABELS_EN.analyticsRangePicker;
const NOTHING_PICKED: CustomDays = { from: "", to: "" };

function noop(): void {
	// a handler the test does not observe
}

function formatDays(days: CustomDays): string {
	return `${days.from} → ${days.to}`;
}

function renderPicker(preset: Preset, onCustomDaysChange: (days: CustomDays) => void): void {
	render(
		<AnalyticsRangePicker<Preset, Interval>
			presets={PRESETS}
			preset={preset}
			customPreset="custom"
			onPresetChange={noop}
			customDays={NOTHING_PICKED}
			onCustomDaysChange={onCustomDaysChange}
			onCustomApply={noop}
			formatCustomDays={formatDays}
			intervals={INTERVALS}
			interval="day"
			onIntervalChange={noop}
			rangeLabel="—"
		/>,
		{ wrapper: UiKitTestProviders },
	);
}

afterEach((): void => {
	cleanup();
});

describe("AnalyticsRangePicker with nothing picked", () => {
	it("shows a preset the options do not list by its raw value", (): void => {
		renderPicker("legacy", noop);
		expect(screen.getByRole("button", { name: new RegExp(`^${LABELS.range} `, "u") }).textContent).toBe("legacy");
	});

	it("prompts for days, and reports a start with no end on the first click", (): void => {
		const onCustomDaysChange = vi.fn<(days: CustomDays) => void>();
		renderPicker("custom", onCustomDaysChange);

		const trigger = screen.getByRole("button", { name: new RegExp(`^${LABELS.customDays} `, "u") });
		expect(trigger.textContent).toBe(LABELS.pickDays);
		act((): void => {
			fireEvent.click(trigger);
		});
		const [day] = document.querySelectorAll<HTMLButtonElement>("button[data-day]");
		if (day === undefined) {
			throw new Error("no day to pick");
		}
		act((): void => {
			fireEvent.click(day);
		});
		expect(onCustomDaysChange).toHaveBeenCalledWith(expect.objectContaining({ to: "" }));
		expect(onCustomDaysChange.mock.lastCall?.at(0)?.from).not.toBe("");
	});
});
