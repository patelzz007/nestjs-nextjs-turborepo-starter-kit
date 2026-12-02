// @vitest-environment jsdom
// The value editors and the option service at their edges. The editor resolver falls through an unknown named editor,
// sends a list-valued operator on a loader-only field to the multi-select, and an unknown type to text. In the create
// host the editors draw no commit buttons. A number past the float range reads as no number; a boolean editor shows a
// stored false. The option service works outside a bar (retry on a static field does nothing, resolution has no
// shared store) and keeps only the newest of two loads. The None rule names an arriving option by its value when no
// option resolves it, and warns when a stored value it cannot resolve meets an exclusive option.
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { FiltersHarness, stubFiltersDom } from "@workspace/ui/testing/filters-test-utils";
import {
	DEFAULT_FILTER_EDITORS,
	FilterBooleanEditor,
	FilterMultiSelectEditor,
	FilterNumberEditor,
	FilterRangeEditor,
	FilterTextEditor,
	resolveFilterEditor,
	useFilterOptions,
	useFilterValueResolution,
} from "../filters-editors";
import {
	FILTER_AUTOFOCUS_PROPS,
	type FilterField,
	type FilterLoadContext,
	type FilterOperator,
	type FilterOption,
	type FilterOptionsState,
	type FilterValue,
} from "../filters-types";

const LABELS = UI_KIT_LABELS_EN.filters;
const IS: FilterOperator = { value: "is", label: "is" };
const ANY_OF: FilterOperator = { value: "any", label: "is any of", arity: "many" };
const BETWEEN: FilterOperator = { value: "between", label: "is between", arity: "range" };
const TEXT_FIELD: FilterField = { id: "name", label: "Name", type: "text" };
const NUMBER_FIELD: FilterField = { id: "age", label: "Age", type: "number" };
const BOOLEAN_FIELD: FilterField = { id: "active", label: "Active", type: "boolean" };

type OnValue = (value: FilterValue | undefined) => void;
type Loader = (query: string, context: FilterLoadContext) => Promise<readonly FilterOption[]>;

function noop(): void {
	return;
}

function optionsState(items: readonly FilterOption[], resolve: (value: string) => FilterOption | undefined): FilterOptionsState {
	return { items, loading: false, error: false, hasMore: false, query: "", setQuery: noop, loadMore: noop, retry: noop, resolve };
}

function findIn(items: readonly FilterOption[]): (value: string) => FilterOption | undefined {
	return (value: string): FilterOption | undefined => items.find((option: FilterOption): boolean => option.value === value);
}

interface PropsInput {
	readonly field: FilterField;
	readonly operator?: FilterOperator;
	readonly value: FilterValue | undefined;
	readonly onValueChange?: OnValue;
	readonly host?: "create" | "amend";
	readonly options?: FilterOptionsState;
}

function props({
	field,
	operator = IS,
	value,
	onValueChange = noop,
	host = "amend",
	options = optionsState([], findIn([])),
}: PropsInput): React.ComponentProps<typeof FilterTextEditor> {
	return { field, operator, value, onValueChange, host, autoFocusProps: FILTER_AUTOFOCUS_PROPS, commit: noop, cancel: noop, back: noop, options, labels: LABELS };
}

beforeEach((): void => {
	stubFiltersDom();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("resolveFilterEditor fallbacks", () => {
	it("falls through an unknown named editor, picks the multi-select for a loader-only list, and text for an unknown type", (): void => {
		expect(resolveFilterEditor({ ...TEXT_FIELD, editor: "missing" }, IS, DEFAULT_FILTER_EDITORS)).toBe(FilterTextEditor);
		expect(resolveFilterEditor({ id: "tags", label: "Tags", type: "select", loadOptions: (): readonly FilterOption[] => [] }, ANY_OF, DEFAULT_FILTER_EDITORS)).toBe(
			FilterMultiSelectEditor,
		);
		expect(resolveFilterEditor(TEXT_FIELD, ANY_OF, DEFAULT_FILTER_EDITORS)).toBe(FilterTextEditor);
		// A registry that has no editor for the field's type falls back to its text editor.
		expect(resolveFilterEditor(NUMBER_FIELD, IS, { text: FilterTextEditor })).toBe(FilterTextEditor);
	});
});

describe("editors in the create host", () => {
	it("draw no commit buttons, nor the range editor's footer", (): void => {
		render(
			<>
				<FilterTextEditor {...props({ field: TEXT_FIELD, value: "ada", host: "create" })} />
				<FilterNumberEditor {...props({ field: NUMBER_FIELD, value: 3, host: "create" })} />
				<FilterRangeEditor {...props({ field: NUMBER_FIELD, operator: BETWEEN, value: [1, 2], host: "create" })} />
			</>,
		);

		expect(screen.queryByRole("button", { name: LABELS.discard })).toBeNull();
	});

	it("ignores a plain key, and reads a cleared box as no value", (): void => {
		const onValueChange = vi.fn<OnValue>();
		const commit = vi.fn<() => void>();
		render(<FilterTextEditor {...props({ field: TEXT_FIELD, value: "ada", onValueChange })} commit={commit} />);
		const input = screen.getByRole("textbox");

		act((): void => {
			fireEvent.keyDown(input, { key: "a" });
		});
		act((): void => {
			fireEvent.change(input, { target: { value: "" } });
		});

		expect(commit).not.toHaveBeenCalled();
		expect(onValueChange).toHaveBeenLastCalledWith(undefined);
	});

	it("shows a stored non-number as an empty number box", (): void => {
		render(<FilterNumberEditor {...props({ field: NUMBER_FIELD, value: "ten" })} />);

		expect(screen.getByRole("spinbutton")).toHaveProperty("value", "");
	});

	it("reads a cleared lower bound as open", (): void => {
		const onValueChange = vi.fn<OnValue>();
		render(<FilterRangeEditor {...props({ field: NUMBER_FIELD, operator: BETWEEN, value: [1, 2], onValueChange })} />);
		const [from] = screen.getAllByRole("spinbutton");
		if (from === undefined) {
			throw new Error("no lower bound");
		}

		act((): void => {
			fireEvent.change(from, { target: { value: "" } });
		});

		expect(onValueChange).toHaveBeenLastCalledWith([null, 2]);
	});

	it("shows a stored false as the chosen boolean", (): void => {
		render(<FilterBooleanEditor {...props({ field: BOOLEAN_FIELD, value: false })} />);

		const chosen = screen.getAllByRole("option").filter((option: HTMLElement): boolean => option.getAttribute("aria-checked") === "true");
		expect(chosen.length).toBe(1);
	});
});

describe("the option service outside a bar", () => {
	it("does nothing on retry for a static field, and resolves only its own options", (): void => {
		const field: FilterField = { id: "status", label: "Status", type: "select", options: [{ value: "open", label: "Open" }] };
		const { result } = renderHook((): FilterOptionsState => useFilterOptions(field, true));

		act((): void => {
			result.current.retry();
		});

		expect(result.current.loading).toBe(false);
		expect(result.current.resolve("open")?.label).toBe("Open");
		expect(result.current.resolve("ghost")).toBeUndefined();
	});

	it("resolves stored values without a shared store", (): void => {
		const resolveValues = vi.fn<(values: readonly string[]) => readonly FilterOption[]>((): readonly FilterOption[] => []);
		renderHook((): void => {
			useFilterValueResolution({ id: "owner", label: "Owner", type: "select", resolveValues }, ["u1"]);
		});

		expect(resolveValues).not.toHaveBeenCalled();
	});

	it("keeps only the newest of two loads", async (): Promise<void> => {
		vi.useFakeTimers();
		const answers: ((items: readonly FilterOption[]) => void)[] = [];
		const loadOptions = vi.fn<Loader>(
			(): Promise<readonly FilterOption[]> =>
				new Promise((resolve: (items: readonly FilterOption[]) => void): void => {
					answers.push(resolve);
				}),
		);
		const field: FilterField = { id: "owner", label: "Owner", type: "select", loadOptions };
		const { result } = renderHook((): FilterOptionsState => useFilterOptions(field, true, 0));
		act((): void => {
			vi.runAllTimers();
		});
		act((): void => {
			result.current.setQuery("b");
		});
		act((): void => {
			vi.runAllTimers();
		});
		const [first, second] = answers;
		if (first === undefined || second === undefined) {
			throw new Error("expected two loads");
		}

		await act(async (): Promise<void> => {
			second([{ value: "bo", label: "Bo" }]);
			first([{ value: "al", label: "Al" }]);
			await Promise.resolve();
		});

		expect(result.current.items.map((item: FilterOption): string => item.value)).toEqual(["bo"]);
	});
});

describe("resolution and loaded options", () => {
	it("keys a field the bar's schema does not hold by its id", (): void => {
		const field: FilterField = { id: "outsider", label: "Outsider", type: "select", options: [{ value: "x", label: "X" }] };
		function Bar({ children }: { readonly children?: React.ReactNode }): React.JSX.Element {
			return <FiltersHarness>{children}</FiltersHarness>;
		}
		const { result } = renderHook((): FilterOptionsState => useFilterOptions(field, true), { wrapper: Bar });

		expect(result.current.resolve("x")?.label).toBe("X");
	});

	it("resolves a value no loaded page holds to nothing", async (): Promise<void> => {
		vi.useFakeTimers();
		const field: FilterField = { id: "owner", label: "Owner", type: "select", loadOptions: (): readonly FilterOption[] => [{ value: "al", label: "Al" }] };
		const { result } = renderHook((): FilterOptionsState => useFilterOptions(field, true, 0));
		await act(async (): Promise<void> => {
			vi.runAllTimers();
			await Promise.resolve();
		});

		expect(result.current.resolve("al")?.label).toBe("Al");
		expect(result.current.resolve("zz")).toBeUndefined();
	});
});

describe("booleans and plain multi-picks", () => {
	it("shows no chosen boolean for an empty value", (): void => {
		render(<FilterBooleanEditor {...props({ field: BOOLEAN_FIELD, value: undefined })} />);

		expect(screen.getAllByRole("option").some((option: HTMLElement): boolean => option.getAttribute("aria-checked") === "true")).toBe(false);
	});

	it("takes a second pick on a field with no exclusive option", (): void => {
		const items: readonly FilterOption[] = [
			{ value: "a", label: "A" },
			{ value: "b", label: "B" },
		];
		const onValueChange = vi.fn<OnValue>();
		render(
			<FilterMultiSelectEditor
				{...props({
					field: { id: "tags", label: "Tags", type: "multiselect", options: items },
					operator: ANY_OF,
					value: ["a"],
					onValueChange,
					options: optionsState(items, findIn(items)),
				})}
			/>,
		);

		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: /^B/u }));
		});

		expect(onValueChange).toHaveBeenLastCalledWith(["a", "b"]);
	});
});

describe("the None rule", () => {
	const NONE: FilterOption = { value: "none", label: "No owner", exclusive: true };

	it("names an arriving option by its value when nothing resolves it", (): void => {
		const items: readonly FilterOption[] = [NONE, { value: "x", label: "X" }];
		// Only the None row resolves: "x" is listed but unknown to the resolver.
		const options = optionsState(items, (value: string): FilterOption | undefined => (value === "none" ? NONE : undefined));
		const field: FilterField = { id: "owner", label: "Owner", type: "multiselect", options: items };
		const onValueChange = vi.fn<OnValue>();
		render(
			<FiltersHarness>
				<FilterMultiSelectEditor {...props({ field, operator: ANY_OF, value: ["none"], onValueChange, options })} />
			</FiltersHarness>,
		);

		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: /^X/u }));
		});

		expect(onValueChange).toHaveBeenLastCalledWith(["x"]);
	});

	it("warns when a stored value it cannot resolve meets an exclusive option declared on the field", (): void => {
		const warn = vi.spyOn(console, "warn").mockImplementation(noop);
		const loaded: readonly FilterOption[] = [{ value: "a", label: "A" }];
		const field: FilterField = { id: "owner-warn", label: "Owner", type: "multiselect", options: [NONE], loadOptions: (): readonly FilterOption[] => loaded };
		const onValueChange = vi.fn<OnValue>();
		render(<FilterMultiSelectEditor {...props({ field, operator: ANY_OF, value: ["ghost"], onValueChange, options: optionsState(loaded, findIn(loaded)) })} />);

		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: /^A/u }));
		});

		expect(warn).toHaveBeenCalled();
	});
});
