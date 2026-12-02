// @vitest-environment jsdom
// The execution board's rollup strip: each active feature's stories done of all, its epic and its dates; picking a
// feature narrows the board to it, picking it again (or "Show every feature") widens it again; the strip folds to
// one line, and is absent while no feature has open work and none is picked.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { epochMs } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FEATURE_ANCESTOR, KANBAN_FIXTURE_NOW } from "@/testing/kanban-test-fixtures";

import type { KanbanFeatureRollup } from "../../lib/kanban-board-model";
import { KanbanRollupStrip } from "../kanban-rollup-strip";

const DAY_MS = 86_400_000;

const SCHEDULED: KanbanFeatureRollup = {
	feature: { ...FEATURE_ANCESTOR, startAt: epochMs(KANBAN_FIXTURE_NOW), dueAt: epochMs(KANBAN_FIXTURE_NOW + DAY_MS) },
	epic: { id: "0199d0c0-0000-7000-8000-0000000005e1", key: "EPIC-1", type: "EPIC", title: "Loyalty" },
	done: 1,
	total: 4,
};
const UNSCHEDULED: KanbanFeatureRollup = {
	feature: { id: "0199d0c0-0000-7000-8000-0000000005f2", key: null, type: "FEATURE", title: "Exports", startAt: null, dueAt: null },
	epic: { id: "0199d0c0-0000-7000-8000-0000000005e2", key: null, type: "EPIC", title: "Reporting" },
	done: 0,
	total: 2,
};
const ORPHAN: KanbanFeatureRollup = {
	feature: { id: "0199d0c0-0000-7000-8000-0000000005f3", key: "FEATURE-9", type: "FEATURE", title: "Search", startAt: null, dueAt: epochMs(KANBAN_FIXTURE_NOW) },
	epic: null,
	done: 3,
	total: 3,
};

afterEach((): void => {
	cleanup();
});

describe("KanbanRollupStrip", () => {
	it("is absent while no feature has open work and none is picked", () => {
		const { container } = render(<KanbanRollupStrip rows={[]} isOpen onToggle={vi.fn()} selectedFeatureId={undefined} onSelectFeature={vi.fn()} />, {
			wrapper: ClientTestProviders,
		});

		expect(container.textContent).toBe("");
	});

	it("counts each feature's stories under its epic, with its dates or a dash", () => {
		render(<KanbanRollupStrip rows={[SCHEDULED, UNSCHEDULED, ORPHAN]} isOpen onToggle={vi.fn()} selectedFeatureId={undefined} onSelectFeature={vi.fn()} />, {
			wrapper: ClientTestProviders,
		});
		const strip = screen.getByRole("region", { name: "Active features" });

		expect(within(strip).getByLabelText("Staff boards: 1 of 4 stories done")).toBeTruthy();
		expect(within(strip).getByText("EPIC-1 · Loyalty")).toBeTruthy();
		expect(within(strip).getByText("Reporting")).toBeTruthy();
		expect(within(strip).getByText("—")).toBeTruthy();
		expect(within(strip).getByText("3/3")).toBeTruthy();
	});

	it("narrows the board to a picked feature, and widens it again from the same row or the clear button", () => {
		const onSelectFeature = vi.fn<(featureId: string | undefined) => void>();
		const onToggle = vi.fn<() => void>();
		render(<KanbanRollupStrip rows={[SCHEDULED, UNSCHEDULED]} isOpen onToggle={onToggle} selectedFeatureId={SCHEDULED.feature.id} onSelectFeature={onSelectFeature} />, {
			wrapper: ClientTestProviders,
		});

		const picked = screen.getByRole("button", { name: /Staff boards/u });
		expect(picked.getAttribute("aria-pressed")).toBe("true");
		// A picked feature names itself by its key, or by its level when it has none.
		expect(within(picked).getByText("FEATURE-3")).toBeTruthy();

		fireEvent.click(picked);
		fireEvent.click(screen.getByRole("button", { name: /Exports/u }));
		fireEvent.click(screen.getByRole("button", { name: "Show every feature" }));
		fireEvent.click(screen.getByRole("button", { name: /Active features/u }));

		expect(onSelectFeature.mock.calls).toEqual([[undefined], [UNSCHEDULED.feature.id], [undefined]]);
		expect(onToggle).toHaveBeenCalledOnce();
	});

	it("names a picked feature without a key by its level, and folds to one line", () => {
		render(<KanbanRollupStrip rows={[UNSCHEDULED]} isOpen selectedFeatureId={UNSCHEDULED.feature.id} onToggle={vi.fn()} onSelectFeature={vi.fn()} />, {
			wrapper: ClientTestProviders,
		});
		expect(within(screen.getByRole("button", { name: /Exports/u })).getByText("FEATURE")).toBeTruthy();
		cleanup();

		render(<KanbanRollupStrip rows={[UNSCHEDULED]} isOpen={false} selectedFeatureId={undefined} onToggle={vi.fn()} onSelectFeature={vi.fn()} />, {
			wrapper: ClientTestProviders,
		});
		expect(screen.queryByRole("list")).toBeNull();
		expect(screen.getByRole("button", { name: /Active features/u }).getAttribute("aria-expanded")).toBe("false");
	});
});
