// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { describe, expect, it, vi } from "vitest";
import { FEATURE_EXAMPLES as TRACE_EXAMPLES } from "@/components/component-showcase/generated/examples/trace";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { Trace14Example } from "@/components/component-showcase/examples/trace/trace-14";
import { Trace16Example } from "@/components/component-showcase/examples/trace/trace-16";
import { Trace17Example } from "@/components/component-showcase/examples/trace/trace-17";
import { Trace19Example } from "@/components/component-showcase/examples/trace/trace-19";
import { Trace2Example } from "@/components/component-showcase/examples/trace/trace-2";
import { Trace22Example } from "@/components/component-showcase/examples/trace/trace-22";
import { Trace3Example } from "@/components/component-showcase/examples/trace/trace-3";
import { Trace5Example } from "@/components/component-showcase/examples/trace/trace-5";
import { Trace9Example } from "@/components/component-showcase/examples/trace/trace-9";
import { ROUTES } from "@/lib/routes";

/** The video pipeline's longest wait: one step after encoding. */
const PIPELINE_TICK_MS = 1_200;
/** Far more ticks than encoding and the two later steps take, so a stuck pipeline still ends the loop. */
const MAX_PIPELINE_TICKS = 200;

/** The examples that render a CodeBlock inside the trace. */
const CODE_BLOCK_TRACE_IDS: readonly string[] = [
	"c-trace-1",
	"c-trace-2",
	"c-trace-3",
	"c-trace-4",
	"c-trace-8",
	"c-trace-9",
	"c-trace-11",
	"c-trace-12",
	"c-trace-14",
	"c-trace-17",
];

/** Longer than the demo resend in trace-14 takes. */
const RESEND_SETTLE_MS = 2000;

describe("Trace gallery example interactions", (): void => {
	installJsdomUiShims();

	it("denying the change approval replaces the prompt with the outcome", (): void => {
		render(<Trace5Example />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("Apply 3 changes to production?")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Deny" }));

		expect(screen.queryByText("Apply 3 changes to production?")).toBeNull();
		expect(screen.getByText("Apply denied. Nothing was changed.")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Plan again" })).toBeTruthy();
	});

	it("explains the access decision rule by rule, with the skipped rules after the deciding one", (): void => {
		render(<Trace19Example />, { wrapper: UiKitTestProviders });

		expect(screen.getAllByText("Maria cannot open Billing settings").length).toBeGreaterThan(0);
		expect(screen.getByText("Denied: needs Billing admin or Admin, not Viewer")).toBeTruthy();
		expect(screen.getByText("Maria is a member of Northwind")).toBeTruthy();
	});

	it("lists every example that embeds a CodeBlock", (): void => {
		const ids = TRACE_EXAMPLES.map((example): string => example.id);
		expect(ids).toEqual(expect.arrayContaining([...CODE_BLOCK_TRACE_IDS]));
	});

	it("stopping the streaming run marks the live step stopped and offers a re-run", (): void => {
		render(<Trace2Example />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("Working")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Stop" }));

		expect(screen.getByText("Stopped by you")).toBeTruthy();
		expect(screen.getByText("Stopped while thinking")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Run again" }));
		expect(screen.getByText("Working")).toBeTruthy();
	});

	it("links the cited dashboards to real admin pages", (): void => {
		render(<Trace3Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByText("Used 2 dashboards"));

		expect(screen.getByRole("link", { name: "Activation funnel, weekly" }).getAttribute("href")).toBe(ROUTES.analytics.index);
		expect(screen.getByRole("link", { name: "Platform overview" }).getAttribute("href")).toBe(ROUTES.home);
	});

	it("re-running the failed jobs restarts the pipeline from the tests", (): void => {
		render(<Trace9Example />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("Tests failed, 2 of 418")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Re-run failed jobs" }));

		expect(screen.getByText("Running 418 tests")).toBeTruthy();
		expect(screen.getByText("Re-running 3 jobs")).toBeTruthy();
	});

	it("resending the webhook appends a delivered attempt", (): void => {
		vi.useFakeTimers();
		try {
			render(<Trace14Example />, { wrapper: UiKitTestProviders });

			expect(screen.getByText("3 attempts")).toBeTruthy();
			fireEvent.click(screen.getByRole("button", { name: "Resend event" }));
			expect(screen.getByText("Sending attempt 4")).toBeTruthy();

			act((): void => {
				vi.advanceTimersByTime(RESEND_SETTLE_MS);
			});
			expect(screen.getByText("Attempt 4 delivered, 200 in 188 ms")).toBeTruthy();
			expect(screen.getByText("4 attempts")).toBeTruthy();
		} finally {
			vi.useRealTimers();
		}
	});

	it("applying a review suggestion renames the finding to its fix", async (): Promise<void> => {
		render(<Trace17Example />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("2 open")).toBeTruthy();
		fireEvent.click(screen.getByText("Null user in getInvoice"));
		fireEvent.click(await screen.findByRole("button", { name: "Apply suggestion" }));

		expect(await screen.findByText("Guarded the null user")).toBeTruthy();
		expect(screen.getByText("1 open")).toBeTruthy();

		fireEvent.click(screen.getByText("Password in the error log"));
		fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));

		expect(await screen.findByText("Dismissed: Password in the error log")).toBeTruthy();
		expect(screen.getByText("0 open")).toBeTruthy();
	});

	it("folds a review finding away again from its own row", (): void => {
		render(<Trace17Example />, { wrapper: UiKitTestProviders });
		const finding = screen.getByRole("button", { name: /Null user in getInvoice/u });

		fireEvent.click(finding);
		expect(finding.getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(finding);

		expect(finding.getAttribute("aria-expanded")).toBe("false");
	});

	it("encodes every rendition, makes thumbnails, publishes, and then stops", (): void => {
		vi.useFakeTimers();
		try {
			render(<Trace22Example />, { wrapper: UiKitTestProviders });
			for (let tick = 0; tick < MAX_PIPELINE_TICKS && screen.queryByText(/^Video ready/u) === null; tick += 1) {
				act((): void => {
					vi.advanceTimersByTime(PIPELINE_TICK_MS);
				});
			}

			expect(screen.getByText("Video ready, 3 renditions published")).toBeTruthy();
			expect(screen.getByText("Published to the CDN")).toBeTruthy();
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("says all fixed once every advisory's fix is applied", (): void => {
		render(<Trace16Example />, { wrapper: UiKitTestProviders });
		for (const trigger of screen.getAllByRole("button", { expanded: false })) {
			fireEvent.click(trigger);
		}
		for (const fix of screen.getAllByRole("button", { name: /^(Upgrade express to 4\.20\.0|Update the lockfile)$/u, hidden: true })) {
			fireEvent.click(fix);
		}

		expect(screen.getByText("all fixed")).toBeTruthy();
	});
});
