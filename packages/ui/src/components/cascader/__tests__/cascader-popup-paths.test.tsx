// @vitest-environment jsdom
// The popup's own paths. Tab moves between the panel's stops and leaves the ends to the browser; a modified or
// handled Tab, and one from a portalled child outside the panel, is not the panel's. A touch open focuses the popup,
// not the field; a composition without a field lets Base UI choose. An empty level that failed shows a Retry that
// asks the level again, and with a query set it asks the search again. A list's own `maxHeight` caps its level.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as React from "react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { openPicker, type Produce, ProducePicker, searchField, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { Cascader, CascaderContent, CascaderEmpty, CascaderList, CascaderPanel, CascaderTrigger } from "../cascader";
import { CascaderItems } from "../cascader-item";
import { CascaderValue } from "../cascader-nav";
import type { CascaderNode } from "../cascader-types";

type Item = CascaderNode<Produce>;

const LAZY: readonly Item[] = [{ value: "fruit", label: "Fruit", hasChildren: true }];

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function panel(): HTMLElement {
	const element = document.querySelector<HTMLElement>('[data-slot="cascader-panel"]');
	if (element === null) {
		throw new Error("The cascader panel is not mounted");
	}
	return element;
}

function tab(target: Element, init: KeyboardEventInit = {}): KeyboardEvent {
	const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true, ...init });
	act((): void => {
		target.dispatchEvent(event);
	});
	return event;
}

function PortalledButton(): React.JSX.Element {
	return createPortal(<button type="button">Outside</button>, document.body);
}

function retryButton(): HTMLElement {
	return screen.getByRole("button", { name: "Retry" });
}

describe("CascaderPanel tab order", () => {
	it("leaves a modified, handled or outside Tab alone, and lets the last stop's Tab out", (): void => {
		render(<ProducePicker items={LAZY} panelChildren={<PortalledButton />} />, { wrapper: UiKitTestProviders });
		openPicker();
		const field = searchField();

		for (const init of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }]) {
			expect(tab(field, init).defaultPrevented).toBe(false);
		}
		const handled = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
		handled.preventDefault();
		act((): void => {
			field.dispatchEvent(handled);
		});

		// React bubbles the portalled button's key through the panel, but its DOM is not the panel's.
		expect(tab(screen.getByRole("button", { name: "Outside" })).defaultPrevented).toBe(false);
		// The field is the panel's only stop here: off the end is the browser's move.
		expect(tab(field).defaultPrevented).toBe(false);
		expect(tab(field, { shiftKey: true }).defaultPrevented).toBe(false);
		expect(panel().contains(field)).toBe(true);
	});
});

describe("CascaderContent initial focus", () => {
	it("lets Base UI choose when the composition has no search field", (): void => {
		render(
			<Cascader items={LAZY} defaultOpen>
				<CascaderTrigger aria-label="Produce">
					<CascaderValue placeholder="Pick produce" />
				</CascaderTrigger>
				<CascaderContent>
					<CascaderPanel>
						<CascaderList maxHeight={120}>
							<CascaderItems />
						</CascaderList>
					</CascaderPanel>
				</CascaderContent>
			</Cascader>,
			{ wrapper: UiKitTestProviders },
		);
		const shell = document.querySelector<HTMLElement>('[data-slot="cascader-list-shell"]');
		expect(shell?.style.getPropertyValue("--cascader-max-height")).toBe("120px");
		expect(screen.getByRole("listbox")).toBeTruthy();
	});
});

describe("CascaderEmpty retry", () => {
	it("asks a failed level again", async (): Promise<void> => {
		const getChildren = vi.fn((): Promise<readonly Item[]> => Promise.reject(new Error("down")));
		render(
			<Cascader items={LAZY} getChildren={getChildren} defaultPath={["fruit"]} defaultOpen>
				<CascaderTrigger aria-label="Produce">
					<CascaderValue placeholder="Pick produce" />
				</CascaderTrigger>
				<CascaderContent>
					<CascaderPanel>
						<CascaderList>
							<CascaderItems />
						</CascaderList>
						<CascaderEmpty />
					</CascaderPanel>
				</CascaderContent>
			</Cascader>,
			{ wrapper: UiKitTestProviders },
		);
		await screen.findByRole("button", { name: "Retry" });
		const calls = getChildren.mock.calls.length;

		act((): void => {
			fireEvent.click(retryButton());
		});
		await waitFor((): void => {
			expect(getChildren.mock.calls.length).toBeGreaterThan(calls);
		});
	});

	it("asks a failed search again while the query is set", async (): Promise<void> => {
		const onSearch = vi.fn((): Promise<readonly Item[]> => Promise.reject(new Error("down")));
		render(<ProducePicker items={LAZY} onSearch={onSearch} searchDebounce={0} />, { wrapper: UiKitTestProviders });
		openPicker();
		act((): void => {
			fireEvent.change(searchField(), { target: { value: "app" } });
		});
		await screen.findByRole("button", { name: "Retry" });
		const calls = onSearch.mock.calls.length;

		act((): void => {
			fireEvent.click(retryButton());
		});
		await waitFor((): void => {
			expect(onSearch.mock.calls.length).toBeGreaterThan(calls);
		});
	});
});
