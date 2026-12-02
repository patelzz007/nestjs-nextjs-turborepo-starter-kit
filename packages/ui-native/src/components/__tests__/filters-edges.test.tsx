import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { createFilterGroup, createFilterQuery, createFilterRule, FILTER_LIMITS, type FilterGroupNode, type FilterOperator } from "@workspace/ui-kit-logic";
import CircleIcon from "lucide-react-native/icons/circle";
import * as React from "react";
import { AccessibilityInfo } from "react-native";

import { DEFAULT_FILTER_LABELS, type FilterBarField, type FilterBarOption } from "../../lib/filters";
import { SHEET_MOTION } from "../../lib/motion";
import { Filters } from "../filters";

const PEOPLE: readonly FilterBarOption[] = [
	{ value: "u1", label: "Grace" },
	{ value: "u2", label: "Linus" },
];

const ANY_OF: readonly FilterOperator[] = [{ value: "in", label: "is one of", arity: "many" }];

/** An empty group wrapped in `levels` more groups. */
function nested(levels: number): FilterGroupNode {
	return createFilterGroup({ id: `g${String(levels)}`, rules: levels === 0 ? [] : [nested(levels - 1)] });
}

interface Deferred {
	readonly promise: Promise<readonly FilterBarOption[]>;
	readonly resolve: (items: readonly FilterBarOption[]) => void;
	readonly reject: (error: Error) => void;
}

function deferred(): Deferred {
	let settle: (items: readonly FilterBarOption[]) => void = jest.fn();
	let fail: (error: Error) => void = jest.fn();
	const promise = new Promise<readonly FilterBarOption[]>((resolve, reject): void => {
		settle = resolve;
		fail = reject;
	});
	return { promise, resolve: settle, reject: fail };
}

async function flush(): Promise<void> {
	await act(async (): Promise<void> => {
		await Promise.resolve();
	});
}

async function settle(): Promise<void> {
	await act((): void => {
		jest.advanceTimersByTime(SHEET_MOTION.exit.duration);
	});
}

async function openField(label: string): Promise<void> {
	await fireEvent.press(screen.getByRole("button", { name: "Add filter" }));
	await fireEvent.press(screen.getByRole("button", { name: label }));
}

beforeEach((): void => {
	jest.useFakeTimers();
	jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((): void => undefined);
});

afterEach((): void => {
	jest.useRealTimers();
	jest.restoreAllMocks();
});

describe("Filters' loaded options", () => {
	it("picks one loaded option for a single-choice field", async () => {
		const onQueryChange = jest.fn();
		const loadOptions = jest.fn((): Promise<readonly FilterBarOption[]> => Promise.resolve(PEOPLE));
		await render(<Filters fields={[{ id: "owner", label: "Owner", type: "select", loadOptions }]} query={createFilterQuery()} onQueryChange={onQueryChange} />);

		await openField("Owner");
		await flush();
		await fireEvent.press(screen.getByRole("radio", { name: "Linus" }));
		await fireEvent.press(screen.getByRole("button", { name: "Apply" }));

		expect(onQueryChange).toHaveBeenCalledWith(expect.objectContaining({ rules: [expect.objectContaining({ value: "u2" })] }), expect.anything());
	});

	it("drops a load that answers, or fails, after the sheet has closed", async () => {
		const loads = [deferred(), deferred()];
		const loadOptions = jest.fn((): Promise<readonly FilterBarOption[]> => loads.at(loadOptions.mock.calls.length - 1)?.promise ?? Promise.resolve([]));
		await render(<Filters fields={[{ id: "owner", label: "Owner", type: "multiselect", loadOptions }]} query={createFilterQuery()} onQueryChange={jest.fn()} />);

		await openField("Owner");
		await fireEvent.press(screen.getByRole("button", { name: /close/iu }));
		await settle();
		await openField("Owner");
		await fireEvent.press(screen.getByRole("button", { name: /close/iu }));
		await settle();
		await act(async (): Promise<void> => {
			loads.at(0)?.resolve(PEOPLE);
			loads.at(1)?.reject(new Error("offline"));
			await Promise.resolve();
		});

		expect(screen.queryByText(DEFAULT_FILTER_LABELS.error)).toBeNull();
		expect(screen.queryByRole("checkbox", { name: "Grace" })).toBeNull();
	});

	it("names a stored id by itself when its lookup fails", async () => {
		const stored = createFilterQuery([createFilterRule({ id: "r1", path: ["owner"], operator: "has_any_of", value: ["u7"] })]);
		const failing = jest.fn((): Promise<readonly FilterBarOption[]> => Promise.reject(new Error("offline")));
		await render(<Filters fields={[{ id: "owner", label: "Owner", type: "multiselect", options: [], resolveValues: failing }]} query={stored} onQueryChange={jest.fn()} />);
		await flush();
		expect(screen.getByRole("button", { name: "Owner has any of u7" })).toBeOnTheScreen();
	});

	it("ignores a stored id's lookup that answers after the bar has gone", async () => {
		const stored = createFilterQuery([createFilterRule({ id: "r1", path: ["owner"], operator: "has_any_of", value: ["u1"] })]);
		const late = deferred();
		const resolveValues = jest.fn((): Promise<readonly FilterBarOption[]> => late.promise);
		const view = await render(
			<Filters fields={[{ id: "owner", label: "Owner", type: "multiselect", options: [], resolveValues }]} query={stored} onQueryChange={jest.fn()} />,
		);

		await view.unmount();
		await act(async (): Promise<void> => {
			late.resolve(PEOPLE);
			await Promise.resolve();
		});

		expect(resolveValues).toHaveBeenCalledWith(["u1"]);
	});
});

describe("Filters' editors at their edges", () => {
	it("takes one value per line for a many-valued operator, with the field's own placeholder or the default", async () => {
		const onQueryChange = jest.fn();
		const fields: readonly FilterBarField[] = [
			{ id: "tag", label: "Tag", type: "text", operators: ANY_OF, placeholder: "One tag a line" },
			{ id: "code", label: "Code", type: "text", operators: ANY_OF },
		];
		await render(<Filters fields={fields} query={createFilterQuery()} onQueryChange={onQueryChange} />);

		await openField("Tag");
		expect(screen.getByPlaceholderText("One tag a line")).toBeOnTheScreen();
		await fireEvent.changeText(screen.getByLabelText("Tag"), "red\n\n blue \n");
		await fireEvent.press(screen.getByRole("button", { name: "Apply" }));
		expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ rules: [expect.objectContaining({ value: ["red", " blue "] })] }), expect.anything());
		await settle();

		await openField("Code");
		expect(screen.getByPlaceholderText(DEFAULT_FILTER_LABELS.valuePlaceholder)).toBeOnTheScreen();
	});

	it("starts a field with no operators without one, and shows no editor for it", async () => {
		await render(<Filters fields={[{ id: "note", label: "Note", type: "text", operators: [] }]} query={createFilterQuery()} onQueryChange={jest.fn()} />);

		await openField("Note");

		expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
	});

	it("keeps a cleared rule's negation, and shows no editor for a rule whose field is gone", async () => {
		const onQueryChange = jest.fn();
		const initial = createFilterQuery([
			createFilterRule({ id: "r1", path: ["spend"], operator: "eq", value: 40, negated: true }),
			createFilterRule({ id: "r2", path: ["ghost"], operator: "is", value: "x" }),
		]);
		await render(<Filters fields={[{ id: "spend", label: "Spend", type: "number" }]} query={initial} onQueryChange={onQueryChange} />);

		await fireEvent.press(screen.getByRole("button", { name: /^Spend/u }));
		await fireEvent.changeText(screen.getByLabelText("Spend"), "");
		await fireEvent.press(screen.getByRole("button", { name: "Apply" }));
		expect(onQueryChange).toHaveBeenLastCalledWith(
			expect.objectContaining({ rules: [{ id: "r1", type: "rule", path: ["spend"], operator: "eq", negated: true }, expect.objectContaining({ id: "r2" })] }),
			expect.anything(),
		);
		await settle();

		await fireEvent.press(screen.getByRole("button", { name: /^ghost/u }));
		expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
	});

	it("finds a field with an icon by searching", async () => {
		const onQueryChange = jest.fn();
		await render(<Filters fields={[{ id: "status", label: "Status", type: "text", icon: CircleIcon }]} query={createFilterQuery()} onQueryChange={onQueryChange} />);

		await fireEvent.press(screen.getByRole("button", { name: "Add filter" }));
		await fireEvent.changeText(screen.getByLabelText(DEFAULT_FILTER_LABELS.searchFields), "stat");
		await fireEvent.press(screen.getByRole("button", { name: "Status" }));

		expect(screen.getByLabelText("Status")).toBeOnTheScreen();
	});
});

describe("Filters' layouts at their edges", () => {
	it("leaves nested groups out of the bar, and dims a disabled bar", async () => {
		const query = createFilterQuery([createFilterRule({ id: "r1", path: ["title"], operator: "contains", value: "a" }), createFilterGroup({ id: "g1", rules: [] })]);
		await render(<Filters fields={[{ id: "title", label: "Title", type: "text" }]} query={query} onQueryChange={jest.fn()} disabled testID="filters" />);

		expect(screen.getAllByRole("button", { name: /^Title/u })).toHaveLength(1);
		expect(screen.getByTestId("filters")).toHaveProp("className", expect.stringContaining("opacity-60"));
		expect(screen.queryByRole("button", { name: "Add filter" })).toBeNull();
	});

	it("offers no add buttons in a read-only builder, and no deeper group at the deepest level", async () => {
		// The query's own root group is the first level, so this reaches exactly the deepest one allowed.
		const deepest = nested(FILTER_LIMITS.maxDepth - 2);
		const view = await render(<Filters fields={[]} query={createFilterQuery([deepest])} onQueryChange={jest.fn()} mode="builder" readOnly />);
		expect(screen.queryByRole("button", { name: DEFAULT_FILTER_LABELS.addCondition })).toBeNull();

		await view.rerender(<Filters fields={[]} query={createFilterQuery([deepest])} onQueryChange={jest.fn()} mode="builder" />);
		expect(screen.getAllByRole("button", { name: DEFAULT_FILTER_LABELS.addCondition })).toHaveLength(FILTER_LIMITS.maxDepth);
		expect(screen.getAllByRole("button", { name: DEFAULT_FILTER_LABELS.addConditionGroup })).toHaveLength(FILTER_LIMITS.maxDepth - 1);
	});
});
