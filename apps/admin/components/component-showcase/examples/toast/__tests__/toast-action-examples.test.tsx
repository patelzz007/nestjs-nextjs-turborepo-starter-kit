// @vitest-environment jsdom
// The toast examples whose toast carries an action button: each shows its toast from its own trigger, and pressing
// the action closes that toast (some then confirm with a toast of their own).
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Toaster, toastMessage } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Sonner8Example } from "@/components/component-showcase/examples/toast/sonner-8";
import { Sonner9Example } from "@/components/component-showcase/examples/toast/sonner-9";
import { Sonner11Example } from "@/components/component-showcase/examples/toast/sonner-11";
import { Sonner12Example } from "@/components/component-showcase/examples/toast/sonner-12";
import { Sonner13Example } from "@/components/component-showcase/examples/toast/sonner-13";
import { Sonner14Example } from "@/components/component-showcase/examples/toast/sonner-14";
import { Sonner15Example } from "@/components/component-showcase/examples/toast/sonner-15";
import { Sonner16Example } from "@/components/component-showcase/examples/toast/sonner-16";
import { Sonner17Example } from "@/components/component-showcase/examples/toast/sonner-17";
import { Sonner20Example } from "@/components/component-showcase/examples/toast/sonner-20";
import { ToastDo2Example } from "@/components/component-showcase/examples/toast/toast-do-2";
import { ToastDont2Example } from "@/components/component-showcase/examples/toast/toast-dont-2";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** One example: what it is, the button that shows its toast, the toast's title, and its action's label. */
type ActionExample = readonly [name: string, example: () => React.JSX.Element, trigger: string, title: string, action: string];

const EXAMPLES: readonly ActionExample[] = [
	["8 confirm deletion", Sonner8Example, "Confirm Action", "Confirm deletion", "Delete"],
	["9 user message", Sonner9Example, "User Message Toast", "Alex Johnson", "Reply"],
	["11 deployment", Sonner11Example, "Deployment Toast", "Deployment Successful", "View Logs"],
	["12 update", Sonner12Example, "Update Available Toast", "New Version Available", "Update Now"],
	["13 payment", Sonner13Example, "Payment Success Toast", "Payment Successful", "View Receipt"],
	["14 build failed", Sonner14Example, "Build Error Toast", "Build Failed", "Retry Build"],
	["15 invite", Sonner15Example, "Invite Toast", "Sarah Chen", "Accept"],
	["16 session", Sonner16Example, "Session Warning Toast", "Session Expiring", "Extend Session"],
	["17 pull request", Sonner17Example, "PR Merge Toast", "Pull Request #284", "Merge"],
	["20 integration", Sonner20Example, "Integration Toast", "Integration Connected", "Configure"],
	["do: undo an archive", ToastDo2Example, "Archive message", "Message archived", "Undo"],
	["don't: undo a delete", ToastDont2Example, "Delete project", "Project deleted", "Undo"],
];

// jsdom's `Node.contains` does not see through the toast portal the way browsers do; base-ui's outside-press check
// needs the spec behaviour.
function shimmedNodeContains(this: Node, other: Node | null): boolean {
	if (other === null) {
		return false;
	}
	return other === this || (this.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_CONTAINED_BY) !== 0;
}

/** The visible toast titles (base-ui also mirrors titles into a hidden live region, so query by slot). */
function visibleToastTitles(): readonly (string | null)[] {
	return Array.from(document.querySelectorAll("[data-slot='toast-title']"), (node: Element): string | null => node.textContent);
}

describe("Toast examples with an action", (): void => {
	installJsdomUiShims();

	beforeEach((): void => {
		vi.spyOn(Node.prototype, "contains").mockImplementation(shimmedNodeContains);
	});

	afterEach((): void => {
		act((): void => {
			toastMessage.dismiss();
		});
		cleanup();
		vi.restoreAllMocks();
	});

	it.each(EXAMPLES)("%s: the action closes its toast", async (_name, Example, trigger, title, action): Promise<void> => {
		render(
			<>
				<Example />
				<Toaster />
			</>,
			{ wrapper: UiKitTestProviders },
		);

		fireEvent.click(screen.getByRole("button", { name: trigger }));
		await waitFor((): void => {
			expect(visibleToastTitles()).toContain(title);
		});
		const button = Array.from(document.querySelectorAll("[data-slot='toast-action']")).find((node) => node.textContent === action);
		if (button === undefined) {
			throw new Error(`the toast offers "${action}"`);
		}
		fireEvent.click(button);

		await waitFor((): void => {
			expect(visibleToastTitles()).not.toContain(title);
		});
	});
});
