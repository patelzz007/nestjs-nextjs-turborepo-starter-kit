// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { BRAND_NAME } from "@workspace/tokens";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ROUTES, verifyEmailPath } from "@/lib/routes";
import { pageExit } from "@/testing/navigation";

import WebForgotPasswordPage from "../auth/forgot-password/page";
import WebSignupPage from "../auth/signup/page";
import LegacyWebVerifyEmailPage from "../auth/verify-email/[token]/page";
import DashboardError from "../dashboard/error";
import WebError from "../error";
import WebGlobalError from "../global-error";
import WebNotFound from "../not-found";
import WebStatusPage from "../status/page";

// The forms and the status view are specified where they live; here only each page's frame and wiring is under test.
vi.mock("@workspace/client/lib/contexts/identity/forms/forgot-password-form", () => ({ ForgotPasswordForm: (): React.JSX.Element => <p>forgot form</p> }));
vi.mock("@workspace/client/lib/contexts/identity/forms/signup-form", () => ({ SignupForm: (): React.JSX.Element => <p>signup form</p> }));
vi.mock("@/contexts/operations/components/public-status-view", () => ({ PublicStatusView: (): React.JSX.Element => <p>status view</p> }));
vi.mock("next/navigation", async (importOriginal) => {
	const { withNavigationSignals } = await import("@/testing/navigation");
	return withNavigationSignals(await importOriginal<typeof import("next/navigation")>());
});

/** A failure as Next hands it to an error boundary: a server error carries the digest to quote. */
function boundaryError(digest?: string): Error & { readonly digest?: string } {
	return digest === undefined ? new Error("render failed") : Object.assign(new Error("render failed"), { digest });
}

afterEach((): void => {
	cleanup();
});

describe("error boundaries", () => {
	it.each([
		["the public pages' boundary", (error: Error & { readonly digest?: string }, retry: () => void): React.JSX.Element => <WebError error={error} retry={retry} />],
		["the dashboard's boundary", (error: Error & { readonly digest?: string }, retry: () => void): React.JSX.Element => <DashboardError error={error} retry={retry} />],
	])("%s quotes the server's reference and retries on request", (_label, boundary) => {
		const retry = vi.fn<() => void>();
		render(boundary(boundaryError("abc123"), retry), { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeTruthy();
		expect(screen.getByText(/quote reference abc123\.$/u)).toBeTruthy();
		expect(screen.queryByText("render failed")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(retry).toHaveBeenCalledTimes(1);
	});

	it("asks only for a retry when a client error has no reference", () => {
		render(<WebError error={boundaryError()} retry={vi.fn<() => void>()} />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("We couldn't load this page. Try again in a moment.")).toBeTruthy();
	});

	it("replaces the whole document when the root layout itself failed", () => {
		const html = renderToStaticMarkup(
			<UiKitTestProviders>
				<WebGlobalError error={boundaryError("root-9")} retry={vi.fn<() => void>()} />
			</UiKitTestProviders>,
		);

		expect(html).toContain('<html lang="en">');
		expect(html).toContain(`<title>Something went wrong · ${BRAND_NAME}</title>`);
		expect(html).toContain("quote reference root-9.");
	});
});

describe("WebNotFound", () => {
	it("says the page does not exist and links home", () => {
		render(<WebNotFound />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("Page not found")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Back to home" }).getAttribute("href")).toBe(ROUTES.home);
	});
});

describe("auth pages", () => {
	it("frames the forgot-password form with a way back to sign-in", () => {
		render(<WebForgotPasswordPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { name: "Reset password" })).toBeTruthy();
		expect(screen.getByText("forgot form")).toBeTruthy();
		expect(screen.getByRole("link", { name: /back to sign in/iu }).getAttribute("href")).toBe(ROUTES.auth.login);
	});

	it("frames the signup form", () => {
		render(<WebSignupPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { name: "Create account" })).toBeTruthy();
		expect(screen.getByText("signup form")).toBeTruthy();
	});

	it("moves a legacy path-style verification link to the query form", async () => {
		const renderLegacy = async (): Promise<void> => {
			render(await LegacyWebVerifyEmailPage({ params: Promise.resolve({ token: "legacy-token" }) }));
		};

		await expect(pageExit(renderLegacy)).resolves.toEqual({ kind: "redirect", url: verifyEmailPath("legacy-token") });
	});
});

describe("WebStatusPage", () => {
	it("frames the public status view", () => {
		render(<WebStatusPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { name: "Service status" })).toBeTruthy();
		expect(screen.getByText("status view")).toBeTruthy();
	});
});
