// The showcase's sweep: every component's examples rendered, then used control by control the way a reader would.
//
// Jest runs one test file in one worker, so the sweep is split across several files (src/features/showcase/__tests__/
// showcase-examples-<n>.test.tsx), each taking every SHOWCASE_SWEEP_SHARDS-th component. In one file it ran 85 s on its
// own while every other mobile test file had finished, and set the suite's wall time.

import { cleanup, fireEvent, screen } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import type { DocumentPickerAsset } from "expo-document-picker";
import type { ImagePickerAsset } from "expo-image-picker";
import type { TestInstance } from "test-renderer";
import * as React from "react";
import { Linking } from "react-native";
import { z } from "zod";

import { SHOWCASE_FEATURE_SETS } from "../src/features/showcase/generated/feature-sets";
import type { ShowcaseComponentModule, ShowcaseFeature, ShowcaseGuideline } from "../src/features/showcase/showcase-feature";
import * as documentPicker from "./expo-document-picker-fake";
import * as imagePicker from "./expo-image-picker-fake";
import { fakeDeviceBoundaries, itemsOnScreen, measureSliders, renderShowcaseExample, settle } from "./showcase-example";
import { itemsOfShard } from "./shards";

/** What the examples call on the router: the moves are recorded, never made. */
interface RouterStub {
	readonly push: jest.Mock;
	readonly replace: jest.Mock;
	readonly navigate: jest.Mock;
	readonly back: jest.Mock;
	readonly canGoBack: () => boolean;
}

jest.mock("expo-router", (): { readonly useRouter: () => RouterStub } => ({
	useRouter: (): RouterStub => ({ push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: (): boolean => false }),
}));

/** How many files the sweep is split across (one `showcase-examples-<n>.test.tsx` per shard, n = 1…this). */
export const SHOWCASE_SWEEP_SHARDS = 4;

/** One component's examples: its slug and the loader of its module. */
type ShowcaseModuleEntry = readonly [string, () => Promise<ShowcaseComponentModule>];

/** Every component's module (each imports all of its examples). */
const MODULES: readonly ShowcaseModuleEntry[] = [...SHOWCASE_FEATURE_SETS];

/** Renders one example as the showcase does, and checks that it drew. */
async function renderExample(render_: () => React.JSX.Element, testID: string): Promise<void> {
	await renderShowcaseExample(render_(), testID);
}

/** The roles a reader can press. */
const PRESSABLE_ROLES: readonly string[] = ["button", "checkbox", "switch", "radio", "tab", "link", "menuitem", "togglebutton", "combobox"];

/** How many presses one example gets: enough to open its sheets and press what they hold, bounded for long lists. */
const MAX_PRESSES = 24;

/** Using every example of a component with many controls (the trace, the data grid) takes longer than one render. */
const SWEEP_TIMEOUT_MS = 120_000;

/** A screen reader's swipe up on a slider. */
const INCREMENT = { nativeEvent: { actionName: "increment" } };

/** A screen reader's swipe down on a slider. */
const DECREMENT = { nativeEvent: { actionName: "decrement" } };

/**
 * How many times the presses run first to last. A second pass reaches what the first one opened or moved on to: the
 * next step of a wizard or a questionnaire, the editor a picked field opens.
 */
const FORWARD_PASSES = 2;

/** React Native's host element for a text field. */
const TEXT_INPUT_HOST = "TextInput";

/** Every text field on screen, with a placeholder or not. */
function textFields(): TestInstance[] {
	return screen.root?.queryAll((instance: TestInstance): boolean => instance.type === TEXT_INPUT_HOST) ?? [];
}

/** The screen reader actions an element offers (`accessibilityActions`): a sortable row's moves, a stepper's steps. */
const AccessibilityActionsSchema = z.array(z.object({ name: z.string() })).min(1);

/** The names of the screen reader actions `instance` offers; none when it offers none. */
function actionNamesOf(instance: TestInstance): readonly string[] {
	return (AccessibilityActionsSchema.safeParse(instance.props.accessibilityActions).data ?? []).map((action: { readonly name: string }): string => action.name);
}

/** Every element on screen that offers screen reader actions. */
function actionables(): TestInstance[] {
	return screen.root?.queryAll((instance: TestInstance): boolean => actionNamesOf(instance).length > 0) ?? [];
}

/** Performs each screen reader action of each element that offers some (bounded), letting each run out. */
async function performActions(): Promise<void> {
	for (let step = 0; step < MAX_PRESSES; step += 1) {
		const target = actionables().at(step);
		if (target === undefined) {
			break;
		}
		for (const actionName of actionNamesOf(target)) {
			await fireEvent(target, "accessibilityAction", { nativeEvent: { actionName } });
		}
		await settle();
	}
}

/**
 * How many more settles an example gets after its last press, while timers are pending: enough for an upload to fill
 * or a save to show Saved and reset. Bounded, because a spinner's timers never run out.
 */
const RUN_OUT_SETTLES = 4;

/** How many of a menu's items the sweep picks, one per opening. */
const MAX_MENU_ITEMS = 8;

/** Every control a reader can press, in screen order. */
function pressables(): TestInstance[] {
	return PRESSABLE_ROLES.flatMap((role): TestInstance[] => screen.queryAllByRole(role));
}

/** Widths an example is laid out at: a phone held upright, then a tablet's (where a layout may switch). */
const LAYOUT_WIDTHS: readonly number[] = [390, 820];
const LAYOUT_HEIGHT = 600;

/** A scroll view read down to the bottom of a long list, then back at its top. */
const SCROLL_OFFSETS: readonly number[] = [1200, 0];
const SCROLL_CONTENT = { contentSize: { width: 390, height: 2000 }, layoutMeasurement: { width: 390, height: LAYOUT_HEIGHT } };

/** A host element's type is the native view's name; a component's is the component itself. */
const HostTypeSchema = z.string();
const HandlerSchema = z.instanceof(Function);

/** Every native view on screen that hears `handler` (`onLayout`, `onScroll`): where the platform delivers it. */
function hearing(handler: string): TestInstance[] {
	return (
		screen.root?.queryAll((instance: TestInstance): boolean => HostTypeSchema.safeParse(instance.type).success && HandlerSchema.safeParse(instance.props[handler]).success) ??
		[]
	);
}

/** Lays every measured view out at each width in turn, and scrolls every scroll view down and back. */
async function layOutAndScroll(): Promise<void> {
	for (const width of LAYOUT_WIDTHS) {
		for (const view of hearing("onLayout")) {
			await fireEvent(view, "layout", { nativeEvent: { layout: { x: 0, y: 0, width, height: LAYOUT_HEIGHT } } });
		}
	}
	for (const y of SCROLL_OFFSETS) {
		for (const scroller of hearing("onScroll")) {
			await fireEvent(scroller, "scroll", { nativeEvent: { contentOffset: { x: 0, y }, ...SCROLL_CONTENT } });
		}
	}
	for (const scroller of hearing("onContentSizeChange")) {
		await fireEvent(scroller, "contentSizeChange", SCROLL_CONTENT.contentSize.width, SCROLL_CONTENT.contentSize.height);
	}
	await settle();
}

/** Types into every text field on screen (focused, then left) and submits it, then moves every slider up and back down. */
async function fillFields(): Promise<void> {
	for (const field of textFields()) {
		await fireEvent(field, "focus");
		await fireEvent.changeText(field, "Ada");
		await fireEvent(field, "submitEditing");
		await fireEvent(field, "blur");
	}
	await measureSliders();
	for (const slider of screen.queryAllByRole("adjustable")) {
		await fireEvent(slider, "accessibilityAction", INCREMENT);
		await fireEvent(slider, "accessibilityAction", DECREMENT);
	}
}

/** What the reader picks when a press opens the phone's file picker: a PDF. */
const SAMPLE_DOCUMENT: DocumentPickerAsset = { uri: "file:///sweep/report.pdf", name: "report.pdf", size: 24_012, mimeType: "application/pdf", lastModified: 0 };

/** What the reader picks when a press opens the photo library: a photo. */
const SAMPLE_PHOTO: ImagePickerAsset = { uri: "file:///sweep/photo.jpg", fileName: "photo.jpg", mimeType: "image/jpeg", fileSize: 4096, width: 640, height: 480 };

/** Why a picker did not open, in the sweep's last pass. */
const PICKER_REFUSED = new Error("The picker could not open");

/** Presses every control first to last; a press that opened a menu picks each of its items in turn. */
async function pressForward(): Promise<void> {
	for (let step = 0; step < MAX_PRESSES; step += 1) {
		const target = pressables().at(step);
		if (target === undefined) {
			break;
		}
		const before = new Set(itemsOnScreen());
		// Whatever this press opens, the reader picks something in it.
		documentPicker.pickNext(SAMPLE_DOCUMENT);
		imagePicker.pickNext(SAMPLE_PHOTO);
		await fireEvent.press(target);
		await settle();
		// A press that opened a menu: pick each of its items, reopening it from the same control in between.
		const opened = itemsOnScreen().filter((item: TestInstance): boolean => !before.has(item)).length;
		for (let position = 0; position < Math.min(opened, MAX_MENU_ITEMS); position += 1) {
			if (position > 0) {
				const trigger = pressables().at(step);
				if (trigger === undefined) {
					break;
				}
				await fireEvent.press(trigger);
				await settle();
			}
			const added = itemsOnScreen().filter((item: TestInstance): boolean => !before.has(item));
			const item = added.at(position);
			if (item === undefined) {
				break;
			}
			await fireEvent.press(item);
			await settle();
		}
	}
}

/**
 * Uses an example the way a reader would: types into each field, then presses one control after another (sheets
 * opened along the way included), letting what each press starts run out; the example must keep drawing throughout.
 */
async function exerciseExample(render_: () => React.JSX.Element, testID: string): Promise<void> {
	await renderExample(render_, testID);
	await layOutAndScroll();
	for (let pass = 0; pass < FORWARD_PASSES; pass += 1) {
		await fillFields();
		await pressForward();
	}
	await performActions();
	// A long press on each control, for what opens only that way (a context menu), then the first item it opened.
	for (let step = 0; step < MAX_PRESSES; step += 1) {
		const target = pressables().at(step);
		if (target === undefined) {
			break;
		}
		const before = new Set(itemsOnScreen());
		await fireEvent(target, "longPress");
		await settle();
		const [item] = itemsOnScreen().filter((candidate: TestInstance): boolean => !before.has(candidate));
		if (item !== undefined) {
			await fireEvent.press(item);
			await settle();
		}
	}
	// Then last to first, so a pair such as Cancel / Save, or Deny / Apply, is also tried the other way round; this
	// time a picker a press opens cannot open, and copying or opening a link fails (the OS refused), so each
	// example's way of shrugging that off runs too.
	const copyRefused = jest.spyOn(Clipboard, "setStringAsync").mockRejectedValue(PICKER_REFUSED);
	// React Native's Jest setup already mocks `openURL`: restoring a spy on it would wipe its implementation.
	const openUrl = jest.spyOn(Linking, "openURL");
	const opensUrls = openUrl.getMockImplementation();
	openUrl.mockRejectedValue(PICKER_REFUSED);
	for (let step = 0; step < MAX_PRESSES; step += 1) {
		const fresh = pressables();
		const target = fresh.at(fresh.length - 1 - step);
		if (target === undefined || step >= fresh.length) {
			break;
		}
		documentPicker.failNext(PICKER_REFUSED);
		imagePicker.failNext(PICKER_REFUSED);
		await fireEvent.press(target);
		await settle();
		documentPicker.reset();
		imagePicker.reset();
	}
	copyRefused.mockRestore();
	openUrl.mockImplementation(opensUrls);
	// What the last presses started (a save that resets, an upload that completes) runs to its end on this example.
	for (let round = 0; round < RUN_OUT_SETTLES && jest.getTimerCount() > 0; round += 1) {
		await settle();
	}
	expect(screen.getByTestId(testID)).toBeOnTheScreen();
	// Testing Library unmounts only after each test, and one test uses every example of a component in turn: without
	// this, each example stayed mounted under the next, its running rows and timers advancing on every settle, and the
	// trace sweep (22 examples) went from 12 s to 77 s, past its budget on a busy machine.
	await cleanup();
}

/**
 * How long loading the shard's modules may take. On a cold Jest cache that load is where Babel compiles the kit and
 * its ES-module dependencies (TanStack Table, FormatJS), once for the whole file; it runs up front so each test below
 * spends its own (default) time budget rendering, never on whichever module happens to compile first.
 */
const COLD_COMPILE_TIMEOUT_MS = 180_000;

/** Registers the sweep of shard `shard` (0-based): every one of its components rendered, used, and its Do / Don't pairs. */
export function describeShowcaseSweep(shard: number): void {
	const modules = itemsOfShard(MODULES, shard, SHOWCASE_SWEEP_SHARDS);

	beforeAll(async (): Promise<void> => {
		await Promise.all(modules.map(([, load]): Promise<ShowcaseComponentModule> => load()));
	}, COLD_COMPILE_TIMEOUT_MS);

	describe.each(modules)("the %s examples", (_slug, load) => {
		it("render every feature, live", async () => {
			const { features } = await load();
			for (const feature of features) {
				await renderExample((): React.JSX.Element => (feature satisfies ShowcaseFeature).render(), `example-${feature.anchor}`);
				expect(feature.source).toContain(`export function`);
				// One example on screen at a time, as in the sweep below.
				await cleanup();
			}
		});

		it(
			"respond to every control of every feature",
			async () => {
				jest.useFakeTimers();
				fakeDeviceBoundaries();
				try {
					const { features } = await load();
					for (const feature of features) {
						await exerciseExample(feature.render, `used-${feature.anchor}`);
					}
				} finally {
					jest.useRealTimers();
				}
			},
			SWEEP_TIMEOUT_MS,
		);

		it(
			"render and respond on both sides of every Do / Don't pair",
			async () => {
				jest.useFakeTimers();
				fakeDeviceBoundaries();
				try {
					const { guidelines } = await load();
					for (const guideline of guidelines satisfies readonly ShowcaseGuideline[]) {
						await exerciseExample(guideline.do.render, `do-${guideline.do.file}`);
						await exerciseExample(guideline.dont.render, `dont-${guideline.dont.file}`);
					}
				} finally {
					jest.useRealTimers();
				}
			},
			SWEEP_TIMEOUT_MS,
		);
	});
}
