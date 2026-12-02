import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text } from "react-native";

import type * as Reanimated from "react-native-reanimated";
import { makeMutable } from "react-native-reanimated";

import { PAGE_HEADER_ROW_HEIGHT, PageHeader, pageHeaderControlsBottom, titleEntering, titleLeaving, type PageHeaderProps } from "../page-header";

// Layout animations run on the UI thread, which Jest has not got: the worklets are checked directly.
describe("the page title's animations", () => {
	it("bring the new title in from the drift, transparent, and send the old one out the other way", () => {
		expect(titleEntering(24)().initialValues).toEqual({ opacity: 0, transform: [{ translateX: 24 }] });
		expect(titleLeaving(24)().initialValues).toEqual({ opacity: 1, transform: [{ translateX: 0 }] });
		expect(titleLeaving(24)().animations).toHaveProperty("transform");
	});
});

let mockReducedMotion = false;

jest.mock("react-native-reanimated", () => ({
	...jest.requireActual<typeof Reanimated>("react-native-reanimated"),
	__esModule: true,
	useReducedMotion: (): boolean => mockReducedMotion,
}));

afterEach(() => {
	mockReducedMotion = false;
});

interface Handlers {
	readonly onMenu: jest.Mock;
	readonly onBack: jest.Mock;
	readonly onNotifications: jest.Mock;
	readonly onSearch: jest.Mock;
	readonly onHeightChange: jest.Mock;
	readonly onCollapseDistanceChange: jest.Mock;
}

function handlers(): Handlers {
	return { onMenu: jest.fn(), onBack: jest.fn(), onNotifications: jest.fn(), onSearch: jest.fn(), onHeightChange: jest.fn(), onCollapseDistanceChange: jest.fn() };
}

type HeaderOverrides = Partial<Omit<PageHeaderProps, keyof Handlers | "progress" | "collapseDistance">> & { readonly progressValue?: number };

/** Points per Tailwind spacing step (`h-14` = 56). */
const TAILWIND_SPACING_UNIT = 4;

/** Expanded: at the top of the page. */
const AT_TOP = 0;

function header(actions: Handlers, { progressValue = AT_TOP, ...overrides }: HeaderOverrides = {}): React.JSX.Element {
	return (
		<PageHeader
			title="Home"
			subtitle="Your account at a glance"
			titleKey="/"
			titleDrift={0}
			leading="menu"
			topInset={47}
			progress={makeMutable(progressValue)}
			collapseDistance={makeMutable(36)}
			testID="header"
			{...actions}
			{...overrides}
		/>
	);
}

/** A layout event of `height` points. */
function layout(height: number): { readonly nativeEvent: { readonly layout: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } } } {
	return { nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } };
}

describe("PageHeader", () => {
	it("shows the page's title as the screen's heading with its subtitle, the menu and notifications", async () => {
		const actions = handlers();
		await render(header(actions));

		expect(screen.getByRole("header", { name: "Home" })).toBeOnTheScreen();
		expect(screen.getByText("Your account at a glance")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Open menu" }));
		await fireEvent.press(screen.getByRole("button", { name: "Notifications" }));
		expect(actions.onMenu).toHaveBeenCalledTimes(1);
		expect(actions.onNotifications).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
	});

	it("shows a breadcrumb in the subtitle's place, on the same one line, so the header is as tall on every page", async () => {
		const actions = handlers();
		await render(header(actions, { breadcrumb: <Text>Settings › Security</Text> }));

		expect(screen.getByText("Settings › Security")).toBeOnTheScreen();
		expect(screen.queryByText("Your account at a glance")).toBeNull();
		expect(String(screen.getByTestId("header-subtitle-text").props.className).split(" ")).toContain("h-6");
	});

	it("opens the command palette from the search button, left of the notifications button", async () => {
		const actions = handlers();
		await render(header(actions, { testID: "header" }));

		await fireEvent.press(screen.getByRole("button", { name: "Search" }));
		expect(actions.onSearch).toHaveBeenCalledTimes(1);
		const controls = screen.getByTestId("header-controls").children;
		const searchIndex = controls.indexOf(screen.getByTestId("header-search"));
		const bellIndex = controls.indexOf(screen.getByTestId("header-notifications"));
		expect(searchIndex).toBeLessThan(bellIndex);
	});

	it("puts the unread count on the bell's corner and in its name, and nothing at zero", async () => {
		await render(header(handlers(), { notificationCount: 3, testID: "header" }));

		expect(screen.getByRole("button", { name: "Notifications, 3 unread" })).toBeOnTheScreen();
		expect(screen.getByText("3", { includeHiddenElements: true })).toBeOnTheScreen();

		await render(header(handlers(), { notificationCount: 0, testID: "header" }));
		expect(screen.getByRole("button", { name: "Notifications" })).toBeOnTheScreen();
		expect(screen.queryByTestId("header-notification-count", { includeHiddenElements: true })).toBeNull();
	});

	it("leads with back deeper in a stack", async () => {
		const actions = handlers();
		await render(header(actions, { leading: "back", title: "Security", subtitle: "Your password and sign-in", titleKey: "/settings/security" }));

		await fireEvent.press(screen.getByRole("button", { name: "Back" }));

		expect(actions.onBack).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole("button", { name: "Open menu" })).toBeNull();
	});

	it("runs its colour up behind the status bar, and lets touches through everywhere but its controls", async () => {
		await render(header(handlers()));

		expect(screen.getByTestId("header")).toHaveProp("pointerEvents", "box-none");
		expect(screen.getByTestId("header")).toHaveStyle({ paddingTop: 47 });
		expect(screen.getByTestId("header-title")).toBeOnTheScreen();
	});

	it("reports its full height rounded up, and its subtitle line's height (how far it collapses) rounded down", async () => {
		const actions = handlers();
		await render(header(actions));

		await fireEvent(screen.getByTestId("header"), "layout", layout(138.4));
		await fireEvent(screen.getByTestId("header-subtitle-clip"), "layout", layout(35.2));

		expect(actions.onHeightChange).toHaveBeenCalledWith(139);
		// Rounded down: the bar's edge never rises above the pinned row, so no sliver of the page shows under it.
		expect(actions.onCollapseDistanceChange).toHaveBeenCalledWith(35);
	});

	it("collapses by lifting only its background, the subtitle fading in place and the controls never moving", async () => {
		await render(header(handlers(), { progressValue: 1 }));

		expect(screen.getByTestId("header-background")).toHaveStyle({ transform: [{ translateY: -36 }] });
		expect(screen.getByTestId("header-controls")).not.toHaveStyle({ transform: [{ translateY: 36 }] });
		expect(screen.getByTestId("header")).not.toHaveStyle({ transform: [{ translateY: -36 }] });
		// The clip rises with the edge while the text inside it is held in place, fully faded at the end.
		expect(screen.getByTestId("header-subtitle-clip")).toHaveStyle({ transform: [{ translateY: -36 }] });
		expect(screen.getByTestId("header-subtitle-text")).toHaveStyle({ opacity: 0, transform: [{ translateY: 36 }] });
	});

	it("fades the subtitle on an ease, barely at first and halfway at the midpoint", async () => {
		const early = await render(header(handlers(), { progressValue: 0.1 }));
		expect(screen.getByTestId("header-subtitle-text")).toHaveStyle({ opacity: 0.98 });
		await early.unmount();

		await render(header(handlers(), { progressValue: 0.5 }));
		expect(screen.getByTestId("header-subtitle-text")).toHaveStyle({ opacity: 0.5 });
	});

	it("starts expanded: the background in place, on the page's colour", async () => {
		await render(header(handlers()));

		expect(screen.getByTestId("header-background")).toHaveStyle({ transform: [{ translateY: -0 }] });
		expect(screen.getByTestId("header-background")).toHaveProp("className", expect.stringContaining("bg-background"));
	});

	it("stays the page's own colour as it collapses, with no line along its edge (the content sits on the same colour)", async () => {
		await render(header(handlers(), { progressValue: 1 }));

		expect(screen.getByTestId("header-background")).toHaveProp("className", expect.stringContaining("bg-background"));
		expect(screen.queryByTestId("header-hairline")).toBeNull();
	});

	it("shrinks a long title to fit its one line instead of cutting it off", async () => {
		await render(header(handlers(), { title: "Notification settings" }));

		expect(screen.getByTestId("header-title")).toHaveProp("numberOfLines", 1);
		expect(screen.getByTestId("header-title")).toHaveProp("adjustsFontSizeToFit", true);
		expect(screen.getByTestId("header-title")).toHaveProp("minimumFontScale", 0.5);
	});

	it("centres the title, set as the page's heading, with the subtitle centred under it", async () => {
		await render(header(handlers()));

		const titleClasses = String(screen.getByTestId("header-title").props.className).split(" ");
		expect(titleClasses).toEqual(expect.arrayContaining(["font-sans-bold", "text-h2", "text-center"]));
		expect(screen.getByTestId("header-subtitle")).toHaveProp("className", expect.stringContaining("text-center"));
	});

	it("draws its controls row exactly PAGE_HEADER_ROW_HEIGHT tall, where the toasts are anchored", async () => {
		await render(header(handlers()));

		const steps = /\bh-(?<steps>\d+)\b/.exec(String(screen.getByTestId("header-controls").props.className))?.groups?.steps;

		expect(Number(steps) * TAILWIND_SPACING_UNIT).toBe(PAGE_HEADER_ROW_HEIGHT);
	});

	it("moves to a new page's title, leaving the old one hidden from screen readers while it goes", async () => {
		const actions = handlers();
		const view = await render(header(actions));

		await view.rerender(header(actions, { title: "Profile", subtitle: "Your personal details", titleKey: "/profile", titleDrift: 16 }));

		expect(screen.getAllByRole("header")).toHaveLength(1);
		expect(screen.getByRole("header", { name: "Profile" })).toBeOnTheScreen();
		expect(screen.getByText("Your personal details")).toBeOnTheScreen();
		expect(screen.queryByText("Home")).toBeNull();
		expect(screen.getByText("Home", { includeHiddenElements: true })).toBeOnTheScreen();
	});

	it("brings a new page's header in with an entrance when motion is on", async () => {
		const actions = handlers();
		const view = await render(header(actions));

		await view.rerender(header(actions, { title: "Profile", subtitle: "Your personal details", titleKey: "/profile", titleDrift: 16, leading: "back" }));

		expect(screen.container.queryAll((element) => element.props.entering !== undefined).length).toBeGreaterThan(0);
	});

	it("shows a new page's header at once under Reduce Motion, with no entrance that could leave it invisible", async () => {
		mockReducedMotion = true;
		const actions = handlers();
		const view = await render(header(actions));

		await view.rerender(header(actions, { title: "Profile", subtitle: "Your personal details", titleKey: "/profile", titleDrift: 16, leading: "back" }));

		expect(screen.container.queryAll((element) => element.props.entering !== undefined)).toHaveLength(0);
		expect(screen.getByRole("header", { name: "Profile" })).toBeOnTheScreen();
		expect(screen.queryByText("Home", { includeHiddenElements: true })).toBeNull();
	});

	it("updates the title and subtitle in place when the same page renames itself", async () => {
		const actions = handlers();
		const view = await render(header(actions, { title: "Turn on two-factor authentication", titleKey: "/settings/two-factor" }));

		await view.rerender(header(actions, { title: "New backup codes", subtitle: "Keep them somewhere safe", titleKey: "/settings/two-factor" }));

		expect(screen.getByRole("header", { name: "New backup codes" })).toBeOnTheScreen();
		expect(screen.getByText("Keep them somewhere safe")).toBeOnTheScreen();
		expect(screen.queryByText("Turn on two-factor authentication", { includeHiddenElements: true })).toBeNull();
	});
});

describe("PageHeader without a test id", () => {
	function untagged(actions: Handlers, leading: PageHeaderProps["leading"], breadcrumb?: React.ReactNode): React.JSX.Element {
		return (
			<PageHeader
				title="Security"
				subtitle="Sign-in and devices"
				titleKey="/settings/security"
				titleDrift={0}
				leading={leading}
				topInset={47}
				progress={makeMutable(AT_TOP)}
				collapseDistance={makeMutable(36)}
				{...(breadcrumb === undefined ? {} : { breadcrumb })}
				{...actions}
			/>
		);
	}

	it("still offers every control, with back or the menu, and the subtitle or a trail", async () => {
		const actions = handlers();
		const view = await render(untagged(actions, "back"));
		await fireEvent.press(screen.getByRole("button", { name: "Back" }));
		expect(actions.onBack).toHaveBeenCalledTimes(1);
		expect(screen.getByText("Sign-in and devices")).toBeOnTheScreen();

		await view.rerender(untagged(actions, "menu", <Text>{"Settings › Security"}</Text>));
		await fireEvent.press(screen.getByRole("button", { name: "Open menu" }));
		expect(actions.onMenu).toHaveBeenCalledTimes(1);
		expect(screen.getByText("Settings › Security")).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Search" })).toBeOnTheScreen();
	});
});

describe("pageHeaderControlsBottom", () => {
	it("puts what hangs off the header's controls (the toasts) right under the pinned row, below the status bar", () => {
		expect(pageHeaderControlsBottom(47)).toBe(47 + PAGE_HEADER_ROW_HEIGHT);
		expect(pageHeaderControlsBottom(0)).toBe(PAGE_HEADER_ROW_HEIGHT);
	});
});
