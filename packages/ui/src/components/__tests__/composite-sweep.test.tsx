// @vitest-environment jsdom
// The kit's composite components used control by control (testing/control-sweep.tsx): the gantt in every scale,
// the event calendar in every view, the cascader, the filter bar and the time picker. Each must keep drawing
// whatever a reader presses, types or drags, and nothing may log a React error.
import { format } from "node:util";

import { cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { stubCascaderResizeObserver, ProducePicker, PRODUCE, type Produce } from "@workspace/ui/testing/cascader-test-fixtures";
import type { CascaderChildrenResult } from "../cascader/cascader-async";
import type { CascaderMode, CascaderNode } from "../cascader/cascader-types";
import { sweepEveryControl } from "@workspace/ui/testing/control-sweep";
import { installDesktopMatchMedia, installEveryQueryMatchMedia } from "@workspace/ui/testing/desktop-match-media";
import { CalendarHarness, ResizeObserverStub } from "@workspace/ui/testing/event-calendar-test-harness";
import { FiltersHarness, stubFiltersDom, type FiltersHarnessProps } from "@workspace/ui/testing/filters-test-utils";
import { createFilterGroup, createFilterQuery, createFilterRule } from "../filters/filters-query";
import type { FilterField, FilterQuery } from "../filters/filters-types";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";

import { EventCalendarContent } from "../event-calendar/event-calendar-content";
import { EventCalendarNav } from "../event-calendar/event-calendar-nav";
import type { CalendarView } from "../event-calendar/event-calendar-types";
import { Gantt } from "../gantt/gantt";
import { GanttNav } from "../gantt/gantt-nav";
import type { GanttScale } from "../gantt/gantt-types";
import { GanttView } from "../gantt/gantt-view";
import type { EmojiPickerData } from "@workspace/ui/lib/emoji-picker/data";

import {
	ColorPicker,
	ColorPickerArea,
	ColorPickerClear,
	ColorPickerFields,
	ColorPickerInput,
	ColorPickerPanel,
	ColorPickerSlider,
	ColorPickerSwatches,
	ColorPickerSwatchItem,
	ColorPickerWheel,
} from "../color-picker";
import { TableEngineCellSelection } from "../../internal/spreadsheet/cell-selection";
import { TableEngineContainer, type TableEngineTableLayout } from "../../internal/table-engine/table-engine";
import { TableEngineColumnVisibility } from "../../internal/table-engine/table-engine-column-visibility";
import { TableEnginePagination } from "../../internal/table-engine/table-engine-pagination";
import { TableEngineTable } from "../../internal/table-engine/table-engine-table";
import { TableEngineTestHarness, type TableEngineTestTableOptions } from "../../internal/table-engine/testing/table-engine-test-harness";
import { CascaderFooter } from "../cascader/cascader-footer";
import { CascaderItems } from "../cascader/cascader-item";
import { CascaderList } from "../cascader/cascader-popup";
import { DateSelector } from "../date-selector";
import { Kanban, KanbanBoard, KanbanColumn, KanbanColumnContent, KanbanColumnHandle, KanbanItem, KanbanItemHandle, KanbanOverlay, type KanbanValue } from "../kanban";
import { RichTextEditor, useRichTextEditor } from "../rich-text-editor";
import { EmojiPicker } from "../emoji-picker";
import {
	SignaturePad,
	SignaturePadArea,
	SignaturePadClear,
	SignaturePadControls,
	SignaturePadGuide,
	SignaturePadPlaceholder,
	SignaturePadRedo,
	SignaturePadUndo,
} from "../signature-pad";
import { Slider } from "../slider";
import { TimePicker, TimePickerInput, TimePickerPanel } from "../time-picker";

const EMOJI_DATA: EmojiPickerData = {
	locale: "en",
	categories: {},
	emojis: [
		{ id: "1F600", emoji: "😀", label: "grinning face", tags: ["face", "smile"], shortcodes: ["grinning"], category: "smileys", version: 1 },
		{ id: "1F44D", emoji: "👍", label: "thumbs up", tags: ["yes"], shortcodes: ["+1"], category: "people", version: 0.6, skins: ["👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"] },
		{ id: "1F431", emoji: "🐱", label: "cat face", tags: ["pet"], shortcodes: ["cat"], category: "nature", version: 0.6 },
	],
};

/** A whole composite pressed control by control, each press followed by its wait. */
const SWEEP_TIMEOUT_MS = 60_000;

/** One argument of a `console.error` call (React passes a format string and its values). */
type LoggedPart = string | number | boolean | bigint | symbol | object | null | undefined;

const GANTT_SCALES: readonly GanttScale[] = ["day", "week", "month", "quarter", "year"];
const CASCADER_MODES: readonly CascaderMode[] = ["drill", "columns", "tree"];

/** A handler that takes whatever it is given and lets it through. */
function acceptAnything(): undefined {
	return undefined;
}

/** A level of the produce tree loaded in two pages: its first child, then the rest. */
function pageProduce(node: CascaderNode<Produce> | null, context: { readonly cursor?: string | undefined }): CascaderChildrenResult<Produce> {
	const children = PRODUCE.find((entry): boolean => entry.value === node?.value)?.children ?? [];
	return context.cursor === undefined ? { items: children.slice(0, 1), nextCursor: "more" } : { items: children.slice(1) };
}

/** Server search over the produce tree's leaves. */
function searchProduce(query: string): readonly CascaderNode<Produce>[] {
	return PRODUCE.flatMap((node) => node.children ?? []).filter((node) => node.label.toLowerCase().includes(query.toLowerCase()));
}

/** A selected value's chain: it sits under Fruit. */
function resolveToFruit(): readonly CascaderNode<Produce>[] {
	return PRODUCE.slice(0, 1).map((node): CascaderNode<Produce> => ({ value: node.value, label: node.label, hasChildren: true }));
}

/** A field of every value type the filter bar edits. */
const EVERY_TYPE_FIELDS: readonly FilterField[] = [
	{ id: "name", label: "Name", type: "text" },
	{ id: "age", label: "Age", type: "number" },
	{ id: "score", label: "Score", type: "range" },
	{
		id: "status",
		label: "Status",
		type: "select",
		options: [
			{ value: "open", label: "Open" },
			{ value: "closed", label: "Closed" },
		],
	},
	{
		id: "tags",
		label: "Tags",
		type: "multiselect",
		options: [
			{ value: "a", label: "Alpha" },
			{ value: "b", label: "Beta" },
		],
	},
	{ id: "active", label: "Active", type: "boolean" },
];

/** One rule of each type, one negated, and a nested `or` group. */
const EVERY_TYPE_QUERY: FilterQuery = createFilterQuery([
	createFilterRule({ id: "r-name", path: ["name"], operator: "contains", value: "ada" }),
	createFilterRule({ id: "r-age", path: ["age"], operator: "gt", value: 30 }),
	createFilterRule({ id: "r-score", path: ["score"], operator: "between", value: [10, 90] }),
	createFilterRule({ id: "r-status", path: ["status"], operator: "is", value: "open", negated: true }),
	createFilterGroup({
		id: "g-1",
		combinator: "or",
		rules: [
			createFilterRule({ id: "r-tags", path: ["tags"], operator: "is_any_of", value: ["a", "b"] }),
			createFilterRule({ id: "r-active", path: ["active"], operator: "is", value: true }),
		],
	}),
]);

/** The bar's presentations: plain, small and reorderable, and the advanced builder inline and in a popover. */
const FILTER_BAR_VARIANTS: readonly [string, Omit<FiltersHarnessProps, "fields" | "initialQuery">][] = [
	["basic, small, reorderable", { size: "sm", reorderable: true }],
	["advanced inline", { variant: "advanced", advancedMode: "inline", reorderable: true }],
	["advanced in a popover", { variant: "advanced", advancedMode: "popover", advancedAlign: "end" }],
];

/** Every table-engine layout switch on, then the other value of each: two tables between them reach both sides. */
const TABLE_LAYOUTS: readonly [string, TableEngineTableLayout, TableEngineTestTableOptions][] = [
	[
		"every switch on",
		{
			look: "grid",
			dense: true,
			cellBorder: true,
			rowRounded: true,
			stripped: true,
			headerBackground: true,
			footerBackground: true,
			headerSticky: true,
			columnsVisibility: true,
			columnsResizable: true,
			columnsPinnable: true,
			columnsMovable: true,
			columnsDraggable: true,
			rowsDraggable: true,
			rowsPinnable: true,
			cellSelection: true,
			cellFillHandle: true,
			cellFillHandleVariant: "ring",
			cellEditEnterAdvance: true,
		},
		{ initialState: { columnPinning: { start: ["name"], end: ["role"] }, rowPinning: { top: ["p-1"], bottom: [] } } },
	],
	[
		"the other side of each",
		{
			look: "records",
			spacious: true,
			rowBorder: false,
			headerBorder: false,
			width: "auto",
			columnsResizable: true,
			columnsResizeMode: "onEnd",
			cellSelection: true,
			cellSelectionMode: "single",
			cellEditMode: "click",
			cellFillHandleVariant: "square",
			sortCycle: "asc-desc",
		},
		{},
	],
];
const CALENDAR_VIEWS: readonly CalendarView[] = ["month", "week", "day", "days", "agenda", "resource"];

function noopScrollIntoView(): void {
	return;
}

function noAnimations(): readonly Animation[] {
	return [];
}

/** jsdom has no `Range.getClientRects` / `getBoundingClientRect`, which the editor measures the caret with; without layout a range has no boxes. */
function noRangeRects(): DOMRectList {
	return document.createElement("span").getClientRects();
}

function zeroRangeRect(): DOMRect {
	return new DOMRect();
}

let logged: string[] = [];

beforeEach((): void => {
	stubGanttBrowserApis();
	stubCascaderResizeObserver();
	stubFiltersDom();
	installDesktopMatchMedia();
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: noopScrollIntoView });
	Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, writable: true, value: noAnimations });
	Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, writable: true, value: noRangeRects });
	Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, writable: true, value: zeroRangeRect });
	logged = [];
	vi.spyOn(console, "error").mockImplementation((...parts: readonly LoggedPart[]): void => {
		logged.push(format(...parts));
	});
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame"] });
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

/**
 * Where the composites are swept: on a desktop (only the desktop breakpoint matches), or where every media query
 * matches (a phone, a coarse pointer, reduced motion, a dark scheme), so each takes its other branch of each query.
 */
type SweepMedia = "desktop" | "every-query";

function describeComposites(media: SweepMedia): void {
	describe(`the composites (${media})`, () => {
		beforeEach((): void => {
			if (media === "every-query") {
				installEveryQueryMatchMedia();
			}
		});

		describe("the gantt, used in every scale", () => {
			it.each(GANTT_SCALES)(
				"keeps drawing through every control in the %s scale",
				async (scale: GanttScale): Promise<void> => {
					const { container } = render(
						<Gantt defaultEvents={TEST_EVENTS} resources={TEST_RESOURCES} defaultScale={scale} defaultDate={utc(2026, 2, 10)} timeZone={TEST_TIME_ZONE} clock={TEST_CLOCK}>
							<GanttNav />
							<GanttView />
						</Gantt>,
						{ wrapper: GanttTestProviders },
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);
		});

		describe("the gantt with every feature on", () => {
			it.each(["ltr", "rtl"])(
				"keeps drawing through every control, %s",
				async (dir: string): Promise<void> => {
					const { container } = render(
						<div dir={dir}>
							<Gantt
								defaultEvents={TEST_EVENTS}
								resources={TEST_RESOURCES}
								defaultScale="week"
								defaultDate={utc(2026, 2, 10)}
								timeZone={TEST_TIME_ZONE}
								clock={TEST_CLOCK}
								rowCheckboxes
								summaryBars
								zoomControl
								offscreenIndicators
								nowIndicator
								offDays
								dragCreate
								displayScheduleHint
								barLabel="outside"
								columns={[{ id: "owner", title: "Owner", render: ({ resource }): React.ReactNode => resource.title }]}
								treePanel={{ resizable: true, width: 240 }}
								onEventUpdate={acceptAnything}
								onResourceReorder={acceptAnything}
								onSelectSlot={acceptAnything}
								onEventClick={acceptAnything}>
								<GanttNav />
								<GanttView />
							</Gantt>
						</div>,
						{ wrapper: GanttTestProviders },
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);
		});

		describe("the gantt with long-lived features on", () => {
			it(
				"keeps drawing through every control with virtual rows and infinite scroll",
				async (): Promise<void> => {
					const { container } = render(
						<Gantt
							defaultEvents={TEST_EVENTS}
							resources={TEST_RESOURCES}
							defaultScale="week"
							defaultDate={utc(2026, 2, 10)}
							timeZone={TEST_TIME_ZONE}
							clock={TEST_CLOCK}
							rowVirtualization={{ threshold: 1, overscanRows: 1 }}>
							<GanttNav />
							<GanttView />
						</Gantt>,
						{ wrapper: GanttTestProviders },
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);
		});

		/** The editor with every control the kit offers, in one toolbar. */
		function FullEditor(): React.JSX.Element {
			const editor = useRichTextEditor({
				initialContent: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello world" }] }] },
				onChange: vi.fn(),
				placeholder: "Write your message",
				label: "Message",
			});
			return (
				<RichTextEditor editor={editor}>
					<RichTextEditor.Toolbar>
						<RichTextEditor.ControlsGroup>
							<RichTextEditor.Bold />
							<RichTextEditor.Italic />
							<RichTextEditor.Underline />
							<RichTextEditor.Strikethrough />
							<RichTextEditor.Code />
							<RichTextEditor.H2 />
							<RichTextEditor.H3 />
							<RichTextEditor.BulletList />
							<RichTextEditor.OrderedList />
							<RichTextEditor.Blockquote />
							<RichTextEditor.CodeBlock />
							<RichTextEditor.Hr />
							<RichTextEditor.Table />
							<RichTextEditor.AddRow />
							<RichTextEditor.AddColumn />
							<RichTextEditor.DeleteTable />
							<RichTextEditor.Link />
							<RichTextEditor.Unlink />
							<RichTextEditor.CallToAction />
							<RichTextEditor.Undo />
							<RichTextEditor.Redo />
						</RichTextEditor.ControlsGroup>
					</RichTextEditor.Toolbar>
					<RichTextEditor.Content />
					<RichTextEditor.Footer limit={100} />
				</RichTextEditor>
			);
		}

		describe("the rich-text editor, used", () => {
			it(
				"keeps drawing through every toolbar control",
				async (): Promise<void> => {
					const { container } = render(<FullEditor />, { wrapper: UiKitTestProviders });

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);
		});

		interface Card {
			readonly id: string;
			readonly title: string;
		}

		const BOARD: KanbanValue<Card> = {
			todo: [
				{ id: "t1", title: "Write spec" },
				{ id: "t2", title: "Review" },
			],
			doing: [{ id: "d1", title: "Build" }],
			done: [],
		};

		function cardId(card: Card): string {
			return card.id;
		}

		/** A board that keeps its own cards, so a drag lands. */
		function KanbanHarness(): React.JSX.Element {
			const [value, setValue] = React.useState<KanbanValue<Card>>(BOARD);
			return (
				<Kanban<Card> value={value} onValueChange={setValue} getItemValue={cardId}>
					<KanbanBoard>
						{Object.entries(value).map(([columnId, cards]): React.JSX.Element => (
							<KanbanColumn key={columnId} value={columnId}>
								<KanbanColumnHandle aria-label={`Move column ${columnId}`}>{columnId}</KanbanColumnHandle>
								<KanbanColumnContent value={columnId}>
									{cards.map((card): React.JSX.Element => (
										<KanbanItem key={card.id} value={card.id}>
											<KanbanItemHandle aria-label={`Drag ${card.title}`}>{card.title}</KanbanItemHandle>
										</KanbanItem>
									))}
								</KanbanColumnContent>
							</KanbanColumn>
						))}
					</KanbanBoard>
					<KanbanOverlay />
				</Kanban>
			);
		}

		describe("the kanban board, used", () => {
			it(
				"keeps drawing through every handle, by keyboard and by pointer",
				async (): Promise<void> => {
					const { container } = render(<KanbanHarness />, { wrapper: UiKitTestProviders });

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);
		});

		describe("the spreadsheet grid, used", () => {
			it(
				"keeps drawing through every control with cell selection on",
				async (): Promise<void> => {
					const { container } = render(
						<TableEngineTestHarness tableLayout={{ cellSelection: true }}>
							{() => (
								<TableEngineContainer>
									<TableEngineTable />
									<TableEngineCellSelection />
								</TableEngineContainer>
							)}
						</TableEngineTestHarness>,
						{ wrapper: UiKitTestProviders },
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);
		});

		describe("the event calendar, used in every view", () => {
			it.each(CALENDAR_VIEWS)(
				"keeps drawing through every control in the %s view",
				async (view: CalendarView): Promise<void> => {
					const { container } = render(
						<CalendarHarness view={view} resources={[{ id: "room", title: "Room" }]}>
							<EventCalendarNav />
							<EventCalendarContent />
						</CalendarHarness>,
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);
		});

		describe("the table engine in every layout", () => {
			it.each(TABLE_LAYOUTS)(
				"keeps drawing through every control (%s)",
				async (_name: string, layout: TableEngineTableLayout, sortCycle: TableEngineTestTableOptions): Promise<void> => {
					const { container } = render(
						<TableEngineTestHarness tableLayout={layout} tableOptions={sortCycle} onCellsChange={vi.fn()}>
							{(table) => (
								<TableEngineContainer>
									<TableEngineColumnVisibility table={table} trigger={<button type="button">Columns</button>} />
									<TableEngineTable />
									<TableEngineCellSelection />
									<TableEnginePagination />
								</TableEngineContainer>
							)}
						</TableEngineTestHarness>,
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);
		});

		describe("the event calendar with every view setting on, right to left", () => {
			it.each(CALENDAR_VIEWS)(
				"keeps drawing through every control in the %s view",
				async (view: CalendarView): Promise<void> => {
					const { container } = render(
						<div dir="rtl">
							<CalendarHarness
								view={view}
								resources={[
									{ id: "room", title: "Room" },
									{ id: "hall", title: "Hall" },
								]}
								viewSettings={{ weekends: false, weekNumbers: true, nowIndicator: true, offDays: true }}>
								<EventCalendarNav />
								<EventCalendarContent />
							</CalendarHarness>
						</div>,
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);
		});

		describe("pickers and the filter bar, used", () => {
			it(
				"the cascader keeps drawing through every control",
				async (): Promise<void> => {
					const { container } = render(
						<>
							<ProducePicker items={PRODUCE} />
							<ProducePicker items={PRODUCE} multiple />
							<ProducePicker
								items={PRODUCE}
								actions={[
									{ value: "create", label: "Create produce", onSelect: vi.fn() },
									{ value: "import", label: "Import", items: [{ value: "csv", label: "From CSV", onSelect: vi.fn() }] },
								]}
								panelChildren={
									<>
										<CascaderList>
											<CascaderItems />
										</CascaderList>
										<CascaderFooter />
									</>
								}
							/>
						</>,
						{ wrapper: UiKitTestProviders },
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);

			it.each(CASCADER_MODES)(
				"the cascader in %s mode, with every option on, keeps drawing through every control",
				async (mode: CascaderMode): Promise<void> => {
					const { container } = render(
						<>
							<ProducePicker
								items={PRODUCE}
								mode={mode}
								expandTrigger="hover"
								selectable="any"
								indicator
								revealSelected
								searchScope="global"
								defaultValue="apple"
								size="sm"
								virtualize
								virtualizeThreshold={1}
							/>
							<ProducePicker items={PRODUCE} mode={mode} multiple cascade={false} max={2} searchScope="level" defaultValue={["apple"]} size="lg" invalid />
						</>,
						{ wrapper: UiKitTestProviders },
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);

			it(
				"the cascader loading its levels, pages and search hits keeps drawing through every control",
				async (): Promise<void> => {
					const roots: CascaderNode<Produce>[] = PRODUCE.map((node): CascaderNode<Produce> => ({ value: node.value, label: node.label, hasChildren: true }));
					const { container } = render(
						<ProducePicker items={roots} getChildren={pageProduce} onSearch={searchProduce} resolveValue={resolveToFruit} prefetch defaultValue="pear" />,
						{ wrapper: UiKitTestProviders },
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);

			it.each(FILTER_BAR_VARIANTS)(
				"the filter bar (%s) with a rule of every value type keeps drawing through every control",
				async (_name: string, props: Omit<FiltersHarnessProps, "fields" | "initialQuery">): Promise<void> => {
					const { container } = render(<FiltersHarness fields={EVERY_TYPE_FIELDS} initialQuery={EVERY_TYPE_QUERY} showClear {...props} />, { wrapper: UiKitTestProviders });

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);

			it(
				"the filter bar keeps drawing through every control",
				async (): Promise<void> => {
					const { container } = render(<FiltersHarness showClear />, { wrapper: UiKitTestProviders });

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);

			it(
				"the colour picker keeps drawing through every control, in a popover and inline",
				async (): Promise<void> => {
					const { container } = render(
						<>
							<ColorPicker aria-label="Brand" defaultValue="#3366ff" />
							<ColorPicker aria-label="Inline" defaultValue="#ff000080">
								<ColorPickerPanel>
									<ColorPickerArea />
									<ColorPickerWheel />
									<ColorPickerSlider channel="hue" />
									<ColorPickerSlider channel="alpha" />
									<ColorPickerFields />
									<ColorPickerInput />
									<ColorPickerSwatches>
										<ColorPickerSwatchItem value="#000000" />
										<ColorPickerSwatchItem value="#ffffff" />
									</ColorPickerSwatches>
									<ColorPickerClear />
								</ColorPickerPanel>
							</ColorPicker>
						</>,
						{ wrapper: UiKitTestProviders },
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);

			it(
				"the emoji picker keeps drawing through every control",
				async (): Promise<void> => {
					const { container } = render(<EmojiPicker data={EMOJI_DATA} emojiVersion={16} recentStorageKey={null} skinToneStorageKey={null} defaultOpen />, {
						wrapper: UiKitTestProviders,
					});

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);

			it(
				"the signature pad, the slider and the date selector keep drawing through every control",
				async (): Promise<void> => {
					const { container } = render(
						<>
							<SignaturePad>
								<SignaturePadArea>
									<SignaturePadGuide />
									<SignaturePadPlaceholder />
									<SignaturePadControls>
										<SignaturePadUndo />
										<SignaturePadRedo />
										<SignaturePadClear />
									</SignaturePadControls>
								</SignaturePadArea>
							</SignaturePad>
							<Slider defaultValue={[20, 60]} />
							<Slider defaultValue={40} orientation="vertical" />
							<DateSelector defaultValue={{ period: "day", operator: "is", startDate: new Date(2026, 2, 14) }} />
							<DateSelector defaultValue={{ period: "month", operator: "between", startDate: new Date(2026, 0, 1), endDate: new Date(2026, 5, 30) }} />
						</>,
						{ wrapper: UiKitTestProviders },
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);

			it(
				"the time picker keeps drawing through every control, typed, in columns and in a popover",
				async (): Promise<void> => {
					const { container } = render(
						<>
							<TimePicker hourCycle={12} granularity="second" min="06:00" max="20:00" aria-label="Typed">
								<TimePickerInput />
							</TimePicker>
							<TimePicker granularity="second" defaultValue="09:15:30">
								<TimePickerPanel />
							</TimePicker>
							<TimePicker requireConfirm hourCycle={12} />
						</>,
						{ wrapper: UiKitTestProviders },
					);

					await sweepEveryControl();

					expect(container.childElementCount).toBeGreaterThan(0);
					expect(logged).toEqual([]);
				},
				SWEEP_TIMEOUT_MS,
			);
		});
	});
}

describeComposites("desktop");
describeComposites("every-query");
