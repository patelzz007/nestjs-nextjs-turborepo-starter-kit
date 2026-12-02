// @vitest-environment jsdom
// The landing page's showcases, used control by control the way the component gallery's examples are swept
// (testing/showcase-sweep.tsx): typing into every field, pressing every control and walking the first ones with the
// keyboard. Each showcase must keep drawing throughout, and nothing may log a React error.
import { format } from "node:util";

import { render } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { exerciseEveryControl } from "@/testing/showcase-sweep";

import { ACCORDION_FAQ_ITEMS, ACCORDION_REORDER_ITEMS, ACCORDION_STATUS_ITEMS, ACCORDION_VARIANT_ITEMS } from "../accordion-demo-items";
import { AccordionShowcase } from "../accordion-showcase";
import { AlertShowcase } from "../alert-showcase";
import { BreadcrumbShowcase } from "../breadcrumb-showcase";
import { ComboboxShowcase } from "../combobox-showcase";
import { SelectShowcase } from "../select-showcase";
import { ToastShowcase } from "../toast-showcase";

/** The accordion showcase with the landing page's own items. */
function LandingAccordion(): React.JSX.Element {
	return (
		<AccordionShowcase faqItems={ACCORDION_FAQ_ITEMS} statusItems={ACCORDION_STATUS_ITEMS} reorderItems={ACCORDION_REORDER_ITEMS} variantItems={ACCORDION_VARIANT_ITEMS} />
	);
}

const SHOWCASES: readonly [string, React.ComponentType][] = [
	["accordion", LandingAccordion],
	["alert", AlertShowcase],
	["breadcrumb", BreadcrumbShowcase],
	["combobox", ComboboxShowcase],
	["select", SelectShowcase],
	["toast", ToastShowcase],
];

/** More presses than any showcase has controls: each one is swept to its last control, not the gallery's bound. */
const EVERY_CONTROL = 400;
/** A whole showcase pressed control by control, each press followed by its wait, takes a while. */
const SHOWCASE_TIMEOUT_MS = 120_000;

/** One argument of a `console.error` call (React passes a format string and its values). */
type LoggedPart = string | number | boolean | bigint | symbol | object | null | undefined;

describe("the landing page's showcases, used", () => {
	installJsdomUiShims();
	let logged: string[] = [];

	beforeEach((): void => {
		logged = [];
		vi.spyOn(console, "error").mockImplementation((...parts: readonly LoggedPart[]): void => {
			logged.push(format(...parts));
		});
	});

	afterEach((): void => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it.each(SHOWCASES)(
		"%s keeps working through every control",
		async (_name: string, Showcase: React.ComponentType): Promise<void> => {
			vi.useFakeTimers();
			const { container } = render(<Showcase />, { wrapper: UiKitTestProviders });

			await exerciseEveryControl(EVERY_CONTROL);

			expect(container.childElementCount).toBeGreaterThan(0);
			expect(logged).toEqual([]);
		},
		SHOWCASE_TIMEOUT_MS,
	);
});
