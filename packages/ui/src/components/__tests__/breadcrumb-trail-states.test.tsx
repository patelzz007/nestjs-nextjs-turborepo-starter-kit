// @vitest-environment jsdom
// The trail's other states: a loading skeleton, an error without a retry, nothing at all for an empty trail, a hidden
// crumb without a link inside the "more" popover, and the copy button through success, a fallback to the page title,
// failure, a second press while the feedback still shows, and an unmount that clears its timer.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { FileText, Home } from "lucide-react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import type { BreadcrumbItem } from "../breadcrumb-context";
import { BreadcrumbTrail } from "../breadcrumb-trail";

const LABELS = UI_KIT_LABELS_EN.breadcrumbTrail;

const LINKED_ITEMS: readonly BreadcrumbItem[] = [
	{ label: "Home", href: "/", icon: Home },
	{ label: "Rewards", href: "/rewards", icon: FileText },
];

/** Four crumbs, the second without a link, collapsed when `maxItems` is 2. */
const LONG_ITEMS: readonly BreadcrumbItem[] = [
	{ label: "Home", href: "/", icon: Home },
	{ label: "Unlinked", icon: FileText },
	{ label: "Catalog", href: "/catalog", icon: FileText },
	{ label: "Rewards", icon: FileText },
];

const NO_ITEMS: readonly BreadcrumbItem[] = [];

function renderLink(item: BreadcrumbItem): React.ReactElement {
	return <a href={item.href}>{item.label}</a>;
}

let writes: ((text: string) => Promise<void>)[] = [];

function writeText(text: string): Promise<void> {
	const next = writes.shift();
	return next === undefined ? Promise.resolve() : next(text);
}

function succeed(): Promise<void> {
	return Promise.resolve();
}

function refuse(): Promise<void> {
	return Promise.reject(new Error("denied"));
}

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	writes = [];
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.useRealTimers();
	Reflect.deleteProperty(navigator, "clipboard");
});

async function flush(): Promise<void> {
	await act(async (): Promise<void> => {
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
	});
}

function copyButton(): HTMLElement {
	return screen.getByRole("button", { name: LABELS.copyLink });
}

describe("BreadcrumbTrail states", () => {
	it("shows a skeleton while loading, an error without a retry, and nothing for an empty trail", () => {
		const { rerender, container } = render(<BreadcrumbTrail items={NO_ITEMS} status="loading" renderLink={renderLink} />, { wrapper: UiKitTestProviders });
		expect(container.querySelector("nav")).not.toBeNull();

		rerender(<BreadcrumbTrail items={NO_ITEMS} status="error" renderLink={renderLink} />);
		expect(screen.queryByRole("button", { name: LABELS.retry })).toBeNull();

		rerender(<BreadcrumbTrail items={NO_ITEMS} status="ready" renderLink={renderLink} />);
		expect(container.querySelector("nav")).toBeNull();
	});

	it("draws a linked trail with an unlinked crumb in its middle", () => {
		const trail: readonly BreadcrumbItem[] = [
			{ label: "Home", href: "/", icon: Home },
			{ label: "Section", icon: FileText },
			{ label: "Rewards", href: "/rewards", icon: FileText },
		];
		render(<BreadcrumbTrail items={trail} status="ready" renderLink={renderLink} />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("Section").closest("a")).toBeNull();
		expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
	});

	it("lists a hidden crumb without a link as plain text in the popover", () => {
		render(<BreadcrumbTrail items={LONG_ITEMS} status="ready" maxItems={2} renderLink={renderLink} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: UI_KIT_LABELS_EN.breadcrumbTrail.moreBreadcrumbsAriaLabel }));

		expect(screen.getByText("Unlinked")).toBeTruthy();
		expect(screen.getByText("Catalog")).toBeTruthy();
	});

	it("copies the link, falls back to the page title, reports a failure and clears its feedback", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const onCopy = vi.fn<(ok: boolean) => void>();
		const { unmount } = render(<BreadcrumbTrail items={LINKED_ITEMS} status="ready" renderLink={renderLink} onCopy={onCopy} />, { wrapper: UiKitTestProviders });

		writes = [succeed];
		fireEvent.click(copyButton());
		await flush();
		expect(screen.getByText(LABELS.linkCopied)).toBeTruthy();

		writes = [refuse, succeed];
		fireEvent.click(copyButton());
		await flush();

		writes = [refuse, refuse];
		fireEvent.click(copyButton());
		await flush();
		expect(screen.getByText(LABELS.copyFailed)).toBeTruthy();
		expect(copyButton().getAttribute("title")).toBe(LABELS.copyLinkFailedTitle);

		act((): void => {
			vi.advanceTimersByTime(2000);
		});
		expect(screen.queryByText(LABELS.copyFailed)).toBeNull();

		fireEvent.click(copyButton());
		await flush();
		unmount();

		expect(onCopy.mock.calls).toEqual([[true], [true], [false], [true]]);
	});
});
