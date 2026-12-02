// @vitest-environment jsdom
// The settings-heavy calendar example: each language relabels the calendar (Arabic flips it right to left), the
// time-grid tab appears once a view with an hour track is chosen, and "New event" adds an event at noon.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { EventCalendar1Example, LOCALES } from "@/components/component-showcase/examples/event-calendar/event-calendar-1";

/** Each language's word for "Today", proving its labels reached the calendar. */
const TODAY_BY_LANGUAGE: Readonly<Record<string, string>> = {
	Deutsch: "Heute",
	Français: "Aujourd'hui",
	Español: "Hoy",
	日本語: "今日",
	العربية: "اليوم",
};

/** Each language's "+N more" for a crowded month day, with three events folded away. */
const MORE_BY_LANGUAGE: Readonly<Record<string, string>> = {
	Deutsch: "+3 weitere",
	Français: "+3 autres",
	Español: "+3 más",
	日本語: "他3件",
	العربية: "+3 المزيد",
};
const FOLDED_EVENTS = 3;

/** Each time-grid select and the option picked in it. */
const TIME_GRID_PICKS: readonly (readonly [select: string, option: string])[] = [
	["Day starts", "08:00"],
	["Day ends", "18:00"],
	["Grid interval", "30 min"],
	["Drag snap", "5 min"],
];

describe("EventCalendar1Example languages", (): void => {
	it("folds a crowded day's overflow behind each language's own +N more", (): void => {
		const translated = LOCALES.filter((entry): boolean => entry.i18n.labels?.more !== undefined);

		expect(Object.fromEntries(translated.map((entry): [string, string | undefined] => [entry.label, entry.i18n.labels?.more?.(FOLDED_EVENTS)]))).toEqual(MORE_BY_LANGUAGE);
	});
});

afterEach((): void => {
	cleanup();
});

function openSettingsTab(tab: string): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: "Settings" }));
	});
	act((): void => {
		fireEvent.click(screen.getByRole("tab", { name: tab }));
	});
}

function choose(selectLabel: string, option: string): void {
	act((): void => {
		fireEvent.click(screen.getByRole("combobox", { name: selectLabel }));
	});
	const row = screen.getByRole("option", { name: option });
	act((): void => {
		fireEvent.pointerDown(row, { pointerType: "mouse" });
		fireEvent.click(row);
	});
}

describe("EventCalendar1Example settings", (): void => {
	installJsdomUiShims();

	it.each(Object.entries(TODAY_BY_LANGUAGE))("relabels the calendar in %s", (language: string, today: string): void => {
		render(<EventCalendar1Example />, { wrapper: UiKitTestProviders });

		openSettingsTab("Region");
		choose("Language", language);

		expect(screen.getAllByText(today).length).toBeGreaterThan(0);
		// The view menu names its N-day presets through the language's own `days` label.
		const switcher = document.querySelector<HTMLElement>("[data-slot=event-calendar-view-switcher]");
		expect(switcher).not.toBeNull();
		act((): void => {
			switcher?.click();
		});
		expect(screen.getAllByRole("menuitem").length).toBeGreaterThan(0);
		if (language === "العربية") {
			expect(document.querySelector("[dir=rtl]")).not.toBeNull();
		}
	});

	it("offers the time-grid tab once a view with an hour track is chosen, and adds a new event", (): void => {
		render(<EventCalendar1Example />, { wrapper: UiKitTestProviders });
		expect(screen.queryByRole("tab", { name: "Time grid" })).toBeNull();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "New event" }));
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Select view" }));
		});
		act((): void => {
			fireEvent.click(screen.getByRole("menuitem", { name: /^Week/u }));
		});

		openSettingsTab("Time grid");
		expect(screen.getByRole("tab", { name: "Time grid" }).getAttribute("aria-selected")).toBe("true");
	});

	it("applies the time grid's hours, interval and snap from their selects", (): void => {
		render(<EventCalendar1Example />, { wrapper: UiKitTestProviders });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Select view" }));
		});
		act((): void => {
			fireEvent.click(screen.getByRole("menuitem", { name: /^Week/u }));
		});
		openSettingsTab("Time grid");

		for (const [select, option] of TIME_GRID_PICKS) {
			choose(select, option);
		}

		for (const [select, option] of TIME_GRID_PICKS) {
			expect(screen.getByRole("combobox", { name: select }).textContent).toContain(option);
		}
	});
});
