// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	Accordion,
	AccordionContent,
	AccordionItem,
	type AccordionItemStatus,
	type AccordionProps,
	type AccordionRef,
	type AccordionSize,
	AccordionTrigger,
	type AccordionVariant,
	measureAccordionContent,
	toAccordionValues,
} from "../accordion";
import { readPersistedAccordion, useAccordionContext } from "../accordion-context";

const PERSIST_KEY = "accordion-test";

afterEach((): void => {
	cleanup();
	window.sessionStorage.clear();
	window.history.replaceState(null, "", "/");
	vi.restoreAllMocks();
	vi.useRealTimers();
});

interface Section {
	readonly value: string;
	readonly title: string;
}

const SECTIONS: readonly Section[] = [
	{ value: "billing", title: "Billing" },
	{ value: "security", title: "Security" },
	{ value: "team", title: "Team" },
];

/** Three sections, each a trigger and a panel saying "<title> body". */
function renderSections(props: Partial<Omit<AccordionProps, "ref">> = {}, ref?: React.Ref<AccordionRef>): ReturnType<typeof render> {
	return render(
		<Accordion ref={ref} {...props}>
			{SECTIONS.map((section) => (
				<AccordionItem key={section.value} value={section.value} id={`section-${section.value}`}>
					<AccordionTrigger>{section.title}</AccordionTrigger>
					<AccordionContent keepMounted>{`${section.title} body`}</AccordionContent>
				</AccordionItem>
			))}
		</Accordion>,
	);
}

function trigger(name: string): HTMLElement {
	return screen.getByRole("button", { name });
}

/** Whether the section's trigger says it is open. */
function isOpen(name: string): boolean {
	return trigger(name).getAttribute("aria-expanded") === "true";
}

function openSections(): string[] {
	return SECTIONS.filter((section) => isOpen(section.title)).map((section) => section.value);
}

describe("Accordion: opening and closing", () => {
	it("starts closed, opens a section on click and closes it on a second click", (): void => {
		renderSections();
		expect(openSections()).toEqual([]);

		fireEvent.click(trigger("Billing"));
		expect(openSections()).toEqual(["billing"]);

		fireEvent.click(trigger("Billing"));
		expect(openSections()).toEqual([]);
	});

	it("keeps one section open at a time unless `multiple`", (): void => {
		renderSections();
		fireEvent.click(trigger("Billing"));
		fireEvent.click(trigger("Security"));
		expect(openSections()).toEqual(["security"]);

		cleanup();
		renderSections({ multiple: true });
		fireEvent.click(trigger("Billing"));
		fireEvent.click(trigger("Security"));
		expect(openSections()).toEqual(["billing", "security"]);
	});

	it("opens what defaultValue names", (): void => {
		renderSections({ defaultValue: ["team"] });

		expect(openSections()).toEqual(["team"]);
	});

	it("is controlled: a click asks onValueChange and changes nothing until the value changes", (): void => {
		const onValueChange = vi.fn();
		const view = renderSections({ value: [], onValueChange });

		fireEvent.click(trigger("Security"));

		expect(onValueChange).toHaveBeenCalledWith(["security"], expect.anything());
		expect(openSections()).toEqual([]);

		view.rerender(
			<Accordion value={["security"]} onValueChange={onValueChange}>
				{SECTIONS.map((section) => (
					<AccordionItem key={section.value} value={section.value}>
						<AccordionTrigger>{section.title}</AccordionTrigger>
						<AccordionContent>{section.title}</AccordionContent>
					</AccordionItem>
				))}
			</Accordion>,
		);
		expect(openSections()).toEqual(["security"]);
	});

	it("tells an uncontrolled caller too, and still opens", (): void => {
		const onValueChange = vi.fn();
		renderSections({ onValueChange });

		fireEvent.click(trigger("Team"));

		expect(onValueChange).toHaveBeenCalledWith(["team"], expect.anything());
		expect(openSections()).toEqual(["team"]);
	});

	it("never opens a disabled section, and marks it disabled", (): void => {
		render(
			<Accordion>
				<AccordionItem value="locked" disabled>
					<AccordionTrigger>Locked</AccordionTrigger>
					<AccordionContent>Hidden</AccordionContent>
				</AccordionItem>
			</Accordion>,
		);

		fireEvent.click(trigger("Locked"));

		expect(isOpen("Locked")).toBe(false);
		expect(trigger("Locked").closest("[data-slot='accordion-item']")?.hasAttribute("data-disabled")).toBe(true);
	});

	it("names the region when there is no visible heading", (): void => {
		renderSections({ ariaLabel: "Account settings" });

		expect(document.querySelector("[data-slot='accordion']")?.getAttribute("aria-label")).toBe("Account settings");
	});
});

describe("Accordion: the imperative API", () => {
	it("expands and collapses everything (all at once only when `multiple`)", (): void => {
		const ref = React.createRef<AccordionRef>();
		renderSections({ multiple: true }, ref);

		act((): void => ref.current?.expandAll());
		expect(openSections()).toEqual(["billing", "security", "team"]);
		expect(ref.current?.getValue()).toEqual(["billing", "security", "team"]);

		act((): void => ref.current?.collapseAll());
		expect(openSections()).toEqual([]);
	});

	it("opens only the first section on expandAll when one at a time", (): void => {
		const ref = React.createRef<AccordionRef>();
		renderSections({}, ref);

		act((): void => ref.current?.expandAll());

		expect(openSections()).toEqual(["billing"]);
	});

	it("does nothing on expandAll when no section has a value", (): void => {
		const ref = React.createRef<AccordionRef>();
		render(
			<Accordion ref={ref}>
				<AccordionItem>
					<AccordionTrigger>Nameless</AccordionTrigger>
					<AccordionContent>Body</AccordionContent>
				</AccordionItem>
			</Accordion>,
		);

		act((): void => ref.current?.expandAll());

		expect(ref.current?.getValue()).toEqual([]);
	});

	it("expands, collapses and toggles one section, adding to the open ones only when `multiple`", (): void => {
		const ref = React.createRef<AccordionRef>();
		renderSections({ multiple: true }, ref);

		act((): void => ref.current?.expand("billing"));
		act((): void => ref.current?.expand("team"));
		act((): void => ref.current?.expand("team"));
		expect(openSections()).toEqual(["billing", "team"]);

		act((): void => ref.current?.collapse("billing"));
		expect(openSections()).toEqual(["team"]);

		act((): void => ref.current?.toggle("security"));
		expect(openSections()).toEqual(["security", "team"]);
		act((): void => ref.current?.toggle("security"));
		expect(openSections()).toEqual(["team"]);
	});

	it("replaces the open section on expand and toggle when one at a time", (): void => {
		const ref = React.createRef<AccordionRef>();
		renderSections({}, ref);

		act((): void => ref.current?.expand("billing"));
		act((): void => ref.current?.toggle("team"));

		expect(openSections()).toEqual(["team"]);
	});

	it("asks a controlled caller through onValueChange instead of opening itself", (): void => {
		const ref = React.createRef<AccordionRef>();
		const onValueChange = vi.fn();
		renderSections({ value: ["billing"], onValueChange }, ref);

		act((): void => ref.current?.collapseAll());

		expect(onValueChange).toHaveBeenCalledWith([], expect.objectContaining({ reason: "none", isCanceled: false }));
		expect(openSections()).toEqual(["billing"]);
	});
});

describe("Accordion: remembering open sections (persistKey)", () => {
	it("restores the sections open last time, and saves each change", (): void => {
		window.sessionStorage.setItem(PERSIST_KEY, JSON.stringify(["security"]));
		renderSections({ persistKey: PERSIST_KEY });
		expect(openSections()).toEqual(["security"]);

		fireEvent.click(trigger("Team"));

		expect(window.sessionStorage.getItem(PERSIST_KEY)).toBe(JSON.stringify(["team"]));
	});

	it.each([
		["nothing saved", null],
		["broken JSON", "{not json"],
		["something that is not a list of values", JSON.stringify({ open: "billing" })],
	])("starts closed with %s", (_case: string, saved: string | null): void => {
		if (saved !== null) {
			window.sessionStorage.setItem(PERSIST_KEY, saved);
		}

		renderSections({ persistKey: PERSIST_KEY });

		expect(openSections()).toEqual([]);
	});

	it("prefers defaultValue over what was saved", (): void => {
		window.sessionStorage.setItem(PERSIST_KEY, JSON.stringify(["security"]));

		renderSections({ persistKey: PERSIST_KEY, defaultValue: ["billing"] });

		expect(openSections()).toEqual(["billing"]);
	});

	it("keeps working when storage refuses writes (private mode)", (): void => {
		vi.spyOn(Storage.prototype, "setItem").mockImplementation((): void => {
			throw new Error("QuotaExceededError");
		});
		renderSections({ persistKey: PERSIST_KEY });

		fireEvent.click(trigger("Billing"));

		expect(openSections()).toEqual(["billing"]);
	});

	it("saves nothing for a controlled accordion", (): void => {
		renderSections({ persistKey: PERSIST_KEY, value: ["billing"] });

		expect(window.sessionStorage.getItem(PERSIST_KEY)).toBeNull();
	});

	it("reads nothing when storage throws", (): void => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation((): null => {
			throw new Error("SecurityError");
		});

		expect(readPersistedAccordion(PERSIST_KEY)).toBeUndefined();
	});
});

describe("Accordion: deep links (hashSync)", () => {
	it("opens the section the URL's hash names, and keeps the hash on the last opened section", (): void => {
		window.history.replaceState(null, "", "/#section-team");
		renderSections({ hashSync: true, multiple: true });
		expect(openSections()).toEqual(["team"]);

		fireEvent.click(trigger("Billing"));

		expect(window.location.hash).toBe("#section-billing");
	});

	it("opens nothing for a hash that names no section, or no hash at all", (): void => {
		window.history.replaceState(null, "", "/#elsewhere");
		renderSections({ hashSync: true });
		expect(openSections()).toEqual([]);

		cleanup();
		window.history.replaceState(null, "", "/");
		renderSections({ hashSync: true });
		expect(openSections()).toEqual([]);
	});

	it("leaves the URL alone without hashSync", (): void => {
		window.history.replaceState(null, "", "/#section-team");
		renderSections();

		fireEvent.click(trigger("Billing"));

		expect(openSections()).toEqual(["billing"]);
		expect(window.location.hash).toBe("#section-team");
	});
});

describe("Accordion: printing (expandOnPrint)", () => {
	it("opens every section for print, then restores what was open", (): void => {
		renderSections({ expandOnPrint: true, multiple: true, defaultValue: ["security"] });

		act((): void => {
			window.dispatchEvent(new Event("beforeprint"));
		});
		expect(openSections()).toEqual(["billing", "security", "team"]);

		act((): void => {
			window.dispatchEvent(new Event("afterprint"));
		});
		expect(openSections()).toEqual(["security"]);
	});

	it("ignores print without expandOnPrint", (): void => {
		renderSections({ multiple: true });

		act((): void => {
			window.dispatchEvent(new Event("beforeprint"));
		});

		expect(openSections()).toEqual([]);
	});
});

describe("Accordion: drag to reorder", () => {
	function item(name: string): HTMLElement {
		const found = trigger(name).closest<HTMLElement>("[data-slot='accordion-item']");
		if (found === null) {
			throw new Error(`No item for ${name}`);
		}
		return found;
	}

	/** A drag event whose dataTransfer records what the item sets. */
	function dragEvent(): { dataTransfer: { effectAllowed: string; dropEffect: string } } {
		return { dataTransfer: { effectAllowed: "", dropEffect: "" } };
	}

	it("moves the dragged section to where it was dropped, and reports the new order", (): void => {
		const onReorder = vi.fn();
		renderSections({ reorderable: true, onReorder });
		const start = dragEvent();
		const over = dragEvent();

		fireEvent.dragStart(item("Team"), start);
		fireEvent.dragOver(item("Billing"), over);
		fireEvent.drop(item("Billing"), dragEvent());

		expect(start.dataTransfer.effectAllowed).toBe("move");
		expect(over.dataTransfer.dropEffect).toBe("move");
		expect(onReorder).toHaveBeenCalledWith(["team", "billing", "security"]);
	});

	it("reports nothing for a drop on the dragged section itself, or with nothing dragged", (): void => {
		const onReorder = vi.fn();
		renderSections({ reorderable: true, onReorder });

		fireEvent.dragStart(item("Team"), dragEvent());
		fireEvent.drop(item("Team"), dragEvent());
		fireEvent.drop(item("Billing"), dragEvent());

		expect(onReorder).not.toHaveBeenCalled();
	});

	it("forgets a drag that ended without a drop", (): void => {
		const onReorder = vi.fn();
		renderSections({ reorderable: true, onReorder });

		fireEvent.dragStart(item("Team"), dragEvent());
		fireEvent.dragEnd(item("Team"));
		fireEvent.drop(item("Billing"), dragEvent());

		expect(onReorder).not.toHaveBeenCalled();
	});

	it("reports nothing when a section without a value is involved", (): void => {
		const onReorder = vi.fn();
		render(
			<Accordion reorderable onReorder={onReorder}>
				<AccordionItem value="kept">
					<AccordionTrigger>Kept</AccordionTrigger>
				</AccordionItem>
				<AccordionItem>
					<AccordionTrigger>Nameless</AccordionTrigger>
				</AccordionItem>
			</Accordion>,
		);

		fireEvent.dragStart(trigger("Kept").closest("[data-slot='accordion-item']") ?? document.body, dragEvent());
		fireEvent.drop(trigger("Nameless").closest("[data-slot='accordion-item']") ?? document.body, dragEvent());
		// And the other way round: dragging the nameless section onto a named one.
		fireEvent.dragStart(trigger("Nameless").closest("[data-slot='accordion-item']") ?? document.body, dragEvent());
		fireEvent.drop(trigger("Kept").closest("[data-slot='accordion-item']") ?? document.body, dragEvent());

		expect(onReorder).not.toHaveBeenCalled();
	});

	it("is not draggable unless reorderable, and shows a grip only then", (): void => {
		renderSections();
		expect(item("Billing").getAttribute("draggable")).toBeNull();

		cleanup();
		renderSections({ reorderable: true });
		expect(item("Billing").getAttribute("draggable")).toBe("true");
		expect(trigger("Billing").querySelector(".lucide-grip-vertical")).not.toBeNull();
	});
});

describe("AccordionItem", () => {
	it("mounts a lazy panel only once it has been opened, and keeps it after closing", (): void => {
		render(
			<Accordion>
				<AccordionItem value="lazy" lazy>
					<AccordionTrigger>Reports</AccordionTrigger>
					<AccordionContent keepMounted>Report body</AccordionContent>
				</AccordionItem>
			</Accordion>,
		);
		expect(screen.queryByText("Report body")).toBeNull();

		fireEvent.click(trigger("Reports"));
		expect(screen.getByText("Report body")).toBeTruthy();

		fireEvent.click(trigger("Reports"));
		expect(screen.getByText("Report body")).toBeTruthy();
	});

	it("moves focus into the panel on open with autofocusContent, and tells onOpenChange", (): void => {
		const frames: FrameRequestCallback[] = [];
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback): number => frames.push(callback));
		const onOpenChange = vi.fn();
		render(
			<Accordion>
				<AccordionItem value="form" autofocusContent onOpenChange={onOpenChange}>
					<AccordionTrigger>Profile</AccordionTrigger>
					<AccordionContent keepMounted>
						<button type="button" disabled>
							Disabled
						</button>
						<input aria-label="Name" />
					</AccordionContent>
				</AccordionItem>
			</Accordion>,
		);

		fireEvent.click(trigger("Profile"));
		for (const frame of frames) {
			frame(0);
		}

		expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" }));
		expect(onOpenChange).toHaveBeenCalledWith(true, expect.anything());
	});

	it("leaves focus on the trigger without autofocusContent", (): void => {
		const frames: FrameRequestCallback[] = [];
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback): number => frames.push(callback));
		render(
			<Accordion>
				<AccordionItem value="form">
					<AccordionTrigger>Profile</AccordionTrigger>
					<AccordionContent keepMounted>
						<input aria-label="Name" />
					</AccordionContent>
				</AccordionItem>
			</Accordion>,
		);
		trigger("Profile").focus();

		fireEvent.click(trigger("Profile"));
		for (const frame of frames) {
			frame(0);
		}

		expect(document.activeElement).toBe(trigger("Profile"));
	});

	it("must be inside an Accordion", (): void => {
		vi.spyOn(console, "error").mockImplementation((): void => undefined);

		expect(() => renderHook(() => useAccordionContext())).toThrow("Accordion parts must be rendered inside <Accordion>.");
	});
});

describe("AccordionTrigger", () => {
	function onlyTrigger(): Element | null {
		return document.querySelector("[data-slot='accordion-trigger']");
	}

	function renderTrigger(props: React.ComponentProps<typeof AccordionTrigger>): void {
		render(
			<Accordion>
				<AccordionItem value="one">
					<AccordionTrigger {...props} />
				</AccordionItem>
			</Accordion>,
		);
	}

	it("shows a chevron by default, or the icon it is given", (): void => {
		renderTrigger({ children: "Plain" });
		expect(document.querySelector("[data-slot='accordion-trigger-icon']")).not.toBeNull();

		cleanup();
		renderTrigger({ children: "Custom", icon: <span data-testid="custom-icon" /> });
		expect(screen.getByTestId("custom-icon")).toBeTruthy();
		expect(document.querySelector("[data-slot='accordion-trigger-icon']")).toBeNull();
	});

	const STATUSES: readonly (readonly [AccordionItemStatus, string])[] = [
		["loading", "lucide-loader-circle"],
		["done", "lucide-check"],
		["error", "lucide-circle-alert"],
	];

	it.each(STATUSES)("shows the %s status instead of the chevron or icon", (status, iconClass): void => {
		renderTrigger({ children: "Sync", status, icon: <span data-testid="custom-icon" /> });

		expect(document.querySelector("[data-slot='accordion-status-icon']")?.getAttribute("class")).toContain(iconClass);
		expect(screen.queryByTestId("custom-icon")).toBeNull();
	});

	it("shows a shortcut and a count, including a zero count", (): void => {
		renderTrigger({ children: "Errors", shortcut: "⌘E", count: 0 });

		expect(onlyTrigger()?.textContent).toBe("Errors⌘E0");
	});

	it("marks every match of the search, whatever its case", (): void => {
		renderTrigger({ children: "Billing and billing history", highlight: " BILL " });

		const marks = [...document.querySelectorAll("mark")].map((mark) => mark.textContent);
		expect(marks).toEqual(["Bill", "bill"]);
		expect(onlyTrigger()?.textContent).toBe("Billing and billing history");
	});

	it("marks a match at the very end, and nothing for a blank search, no match, or a non-text label", (): void => {
		renderTrigger({ children: "Two-factor", highlight: "factor" });
		expect([...document.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual(["factor"]);

		for (const props of [
			{ children: "Billing", highlight: "  " },
			{ children: "Billing", highlight: "zzz" },
			{ children: <strong>Billing</strong>, highlight: "Bill" },
		]) {
			cleanup();
			renderTrigger(props);
			expect(document.querySelectorAll("mark").length).toBe(0);
		}
	});

	it("pins the header with sticky", (): void => {
		renderTrigger({ children: "Pinned", sticky: true });

		expect(trigger("Pinned").parentElement?.getAttribute("class")).toContain("sticky");
	});
});

describe("Accordion: looks", () => {
	const VARIANTS: readonly AccordionVariant[] = ["default", "bordered", "ghost", "flush"];
	const SIZES: readonly (readonly [AccordionSize, string, string])[] = [
		["sm", "min-h-11", "pb-3"],
		["default", "py-4", "pb-4"],
		["lg", "py-5", "pb-5"],
	];

	it.each(VARIANTS)("draws the %s variant", (variant): void => {
		renderSections({ variant });

		expect(document.querySelector("[data-slot='accordion-item']")?.getAttribute("class")).toContain("group/accordion-item");
	});

	it("draws tiles for bordered, and drops the dividers when not separated", (): void => {
		renderSections({ variant: "bordered" });
		expect(document.querySelector("[data-slot='accordion-item']")?.getAttribute("class")).toContain("rounded-lg");

		cleanup();
		renderSections({ separated: false });
		expect(document.querySelector("[data-slot='accordion']")?.getAttribute("class")).toContain("gap-0");
		expect(document.querySelector("[data-slot='accordion-item']")?.getAttribute("class")).not.toContain("not-last:border-b");
	});

	it.each(SIZES)("sizes the %s trigger and content", (size, triggerClass, contentClass): void => {
		renderSections({ size, defaultValue: ["billing"] });

		expect(trigger("Billing").getAttribute("class")).toContain(triggerClass);
		expect(screen.getByText("Billing body").getAttribute("class")).toContain(contentClass);
	});

	it("puts content classes on the panel itself when not animated", (): void => {
		render(
			<Accordion animate={false} defaultValue={["one"]}>
				<AccordionItem value="one">
					<AccordionTrigger>One</AccordionTrigger>
					<AccordionContent className="custom-content">Static</AccordionContent>
				</AccordionItem>
			</Accordion>,
		);

		const panel = screen.getByText("Static");
		expect(panel.dataset.slot).toBe("accordion-content");
		expect(panel.getAttribute("class")).toContain("custom-content");
	});
});

describe("accordion helpers", () => {
	beforeEach((): void => {
		vi.restoreAllMocks();
	});

	it("turns one value or a list into base-ui's list", (): void => {
		expect(toAccordionValues("billing")).toEqual(["billing"]);
		const values: readonly string[] = ["billing", "team"];
		expect(toAccordionValues(values)).toEqual(["billing", "team"]);
		expect(toAccordionValues(values)).not.toBe(values);
	});

	it("measures a panel's full height", (): void => {
		const element = document.createElement("div");
		Object.defineProperty(element, "scrollHeight", { value: 240 });

		expect(measureAccordionContent(element)).toBe(240);
	});
});
