// The last paths each component takes only in an uncommon arrangement: a current crumb with an icon, a plain
// crumb button with nowhere to go, the year list closed by its own toggle and scrolled once laid out, a pie with no
// test id, a strength bar measured before its score changes, a number no longer valid in the picked country, and a
// skeleton bone placing its sweep where it sits on screen.
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import HomeIcon from "lucide-react-native/icons/home";
import * as React from "react";
import { View, type ViewInstance } from "react-native";

import { Breadcrumb } from "../breadcrumb";
import { CalendarNavigator } from "../calendar-navigator";
import { PieChart } from "../chart";
import { PasswordStrengthMeter } from "../password-strength-meter";
import { PhoneInput } from "../phone-input";
import { Skeleton, SkeletonGroup } from "../skeleton";

/** Where a bone sits on the screen, as `measureInWindow` reports it. */
const BONE_BOX: readonly [number, number, number, number] = [24, 80, 200, 16];

/**
 * Jest's React Native mocks `measureInWindow` on the host View's prototype without ever calling back; a probe view
 * reaches that prototype, so the layout pass can answer. Returns the way to put the mock back.
 */
async function answerMeasurements(): Promise<() => void> {
	const probe = React.createRef<ViewInstance>();
	await render(<View ref={probe} />);
	const prototype = Reflect.getPrototypeOf(probe.current ?? {}) ?? {};
	const original = Reflect.getOwnPropertyDescriptor(prototype, "measureInWindow");
	Reflect.defineProperty(prototype, "measureInWindow", {
		configurable: true,
		writable: true,
		value: (callback: (x: number, y: number, width: number, height: number) => void): void => {
			const [x, y, width, height] = BONE_BOX;
			callback(x, y, width, height);
		},
	});
	return (): void => {
		if (original !== undefined) {
			Reflect.defineProperty(prototype, "measureInWindow", original);
		}
	};
}

const LAYOUT = { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 220 } } };

/** The view holding an element: a layout is fired on the view that lays out, as it does not bubble. */
function parentOf<TElement extends { readonly parent: TElement | null }>(element: TElement): TElement {
	const { parent } = element;
	if (parent === null) {
		throw new Error("The element has no parent view.");
	}
	return parent;
}

describe("Closing edges", () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it("tints a current crumb's icon, and a plain button crumb with nowhere to go does nothing when pressed", async () => {
		const onPress = jest.fn();
		await render(
			<Breadcrumb
				variant="card"
				items={[
					{ key: "docs", label: "Docs", onPress },
					{ key: "home", label: "Home", icon: HomeIcon },
				]}
			/>,
		);
		expect(screen.getByText("Home")).toBeOnTheScreen();

		await screen.rerender(
			<Breadcrumb
				variant="buttons"
				items={[
					{ key: "draft", label: "Drafts" },
					{ key: "home", label: "Home", onPress },
				]}
			/>,
		);
		await fireEvent.press(screen.getByRole("button", { name: "Drafts" }));
		expect(onPress).not.toHaveBeenCalled();
	});

	it("closes the year list with its own toggle, and scrolls it to the shown year once laid out", async () => {
		jest.spyOn(Haptics, "selectionAsync").mockResolvedValue(undefined);
		await render(
			<CalendarNavigator month={{ year: 2025, month: 1 }} minMonth={{ year: 2015, month: 1 }} maxMonth={{ year: 2026, month: 12 }} locale="en-MY" onMonthChange={jest.fn()}>
				<View testID="days" />
			</CalendarNavigator>,
		);
		await fireEvent.press(screen.getByRole("button", { name: "Year: 2025" }));
		await fireEvent(screen.getByTestId("year-list"), "layout", LAYOUT);
		expect(screen.getByTestId("year-2025")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("button", { name: "Year: 2025" }));
		expect(screen.getByTestId("days")).toBeOnTheScreen();
	});

	it("draws a pie's slices without a test id", async () => {
		await render(<PieChart slices={[{ key: "direct", label: "Direct", value: 40, color: "chart-1" }]} accessibilityLabel="Visits" />);
		await fireEvent(parentOf(screen.getByRole("image", { name: "Visits: Direct 40" })), "layout", LAYOUT);
		expect(screen.getByRole("image", { name: "Visits: Direct 40" })).toBeOnTheScreen();
	});

	it("slides the strength bar once measured, when the score changes", async () => {
		await render(<PasswordStrengthMeter score={1} label="Weak" percent={25} />);
		await fireEvent(screen.getByRole("progressbar"), "layout", LAYOUT);
		await screen.rerender(<PasswordStrengthMeter score={3} label="Good" percent={75} />);
		expect(screen.getByRole("progressbar", { name: "Password strength: Good" })).toBeOnTheScreen();
	});

	it("empties a number the picked country cannot hold", async () => {
		const onChange = jest.fn();
		await render(<PhoneInput value="+39012" onChange={onChange} defaultCountry="IT" accessibilityLabel="Phone" testID="phone" />);
		await fireEvent.press(screen.getByRole("button", { name: "Country: Italy" }));
		const sheet = screen.getByTestId("phone-countries");
		await fireEvent.changeText(within(sheet).getByPlaceholderText("Search countries"), "verde");
		await fireEvent.press(within(sheet).getByText(/Verde/u));
		expect(onChange).toHaveBeenLastCalledWith("");
	});

	it("places a bone's sweep from where the bone sits on screen", async () => {
		const restore = await answerMeasurements();
		await render(
			<SkeletonGroup accessibilityLabel="Loading">
				<Skeleton className="h-4 w-48" testID="bone" />
			</SkeletonGroup>,
		);
		await fireEvent(parentOf(screen.getByTestId("bone-sweep", { includeHiddenElements: true })), "layout", LAYOUT);
		restore();
		expect(screen.getByTestId("bone-sweep", { includeHiddenElements: true })).toBeOnTheScreen();
	});
});
