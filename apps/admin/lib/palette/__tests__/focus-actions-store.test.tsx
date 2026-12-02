// @vitest-environment jsdom
// The palette's one "actions for what is on screen" slot: the page mounted last owns it and clears it on leaving;
// a server render has none.
import { renderHook } from "@testing-library/react";
import { Pencil } from "lucide-react";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { matchingFocusActions, useFocusActions, usePublishFocusActions, type FocusActions } from "../focus-actions";

function focusOn(heading: string): FocusActions {
	return { heading, actions: [{ id: "edit", label: "Edit", icon: Pencil, run: vi.fn() }] };
}

function Heading(): React.JSX.Element {
	return <span>{useFocusActions()?.heading ?? "nothing"}</span>;
}

describe("focus actions", () => {
	it("shows what the page in focus published, and nothing once it leaves", () => {
		const story = focusOn("STORY-1");
		const reader = renderHook(() => useFocusActions());
		const page = renderHook(() => {
			usePublishFocusActions(story);
		});

		reader.rerender();
		expect(reader.result.current).toBe(story);

		page.unmount();
		reader.rerender();
		expect(reader.result.current).toBeNull();
	});

	it("keeps the newer page's actions when the older page leaves", () => {
		const older = renderHook(() => {
			usePublishFocusActions(focusOn("STORY-1"));
		});
		const newer = focusOn("STORY-2");
		const newerPage = renderHook(() => {
			usePublishFocusActions(newer);
		});

		older.unmount();
		expect(renderHook(() => useFocusActions()).result.current).toBe(newer);
		newerPage.unmount();
	});

	it("publishes nothing for a page with no record yet", () => {
		renderHook(() => {
			usePublishFocusActions(null);
		});

		expect(renderHook(() => useFocusActions()).result.current).toBeNull();
	});

	it("has no actions on the server", () => {
		expect(renderToString(<Heading />)).toBe("<span>nothing</span>");
	});

	it("matches an action without keywords by its label alone", () => {
		expect(matchingFocusActions(focusOn("STORY-1"), "edit").map((action) => action.id)).toEqual(["edit"]);
	});
});
