// @vitest-environment jsdom
// The kit's page-level shells, each a thin presentational wrapper: the analytics page title (with or without its
// actions), the 404 content, the root <html>/<body> document, and the form shell (its error banner, loading submit
// button and optional secondary action).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AnalyticsPageHeader } from "../analytics-page-header";
import { AppDocumentShell } from "../app-document-shell";
import { FormShell } from "../form-shell";
import { NotFoundContent } from "../not-found-content";

afterEach((): void => {
	cleanup();
});

describe("AnalyticsPageHeader", () => {
	it("titles the page and draws its actions beside the title", () => {
		render(<AnalyticsPageHeader title="Revenue" description="Money in, by day" actions={<button type="button">Export</button>} />);

		expect(screen.getByRole("heading", { level: 1, name: "Revenue" })).toBeTruthy();
		expect(screen.getByText("Money in, by day")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
	});

	it("draws no actions row without actions", () => {
		const { container } = render(<AnalyticsPageHeader title="Revenue" description="Money in, by day" className="mb-4" />);

		expect(screen.queryByRole("button")).toBeNull();
		expect(container.firstElementChild?.className).toContain("mb-4");
		expect(container.firstElementChild?.childElementCount).toBe(1);
	});
});

describe("NotFoundContent", () => {
	it("shows the code, title, message and the app's back link", () => {
		render(<NotFoundContent code="404" title="Page not found" message="It may have moved." backLink={<a href="/">Go home</a>} size="sm" />);

		expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeTruthy();
		expect(screen.getByText("It may have moved.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Go home" })).toBeTruthy();
		expect(screen.getByText("404").getAttribute("aria-hidden")).toBe("true");
	});
});

describe("AppDocumentShell", () => {
	it("writes the document in English by default, with its classes on <html> and <body>", () => {
		const markup = renderToStaticMarkup(
			<AppDocumentShell htmlClassName="font-sans" bodyClassName="bg-background">
				<main>Page</main>
			</AppDocumentShell>,
		);

		expect(markup).toContain('<html lang="en" class="font-sans">');
		expect(markup).toContain('<body class="bg-background"><main>Page</main></body>');
	});

	it("takes the app's language and extra element props", () => {
		const markup = renderToStaticMarkup(
			<AppDocumentShell lang="ms" htmlProps={{ dir: "ltr" }} bodyProps={{ id: "app" }}>
				<main>Laman</main>
			</AppDocumentShell>,
		);

		expect(markup).toContain('lang="ms"');
		expect(markup).toContain('dir="ltr"');
		expect(markup).toContain('id="app"');
	});
});

describe("FormShell", () => {
	it("submits through its form and labels the button for the idle state", () => {
		const onSubmit = vi.fn<(event: React.SyntheticEvent<HTMLFormElement>) => void>();
		render(
			<FormShell error={null} isLoading={false} submitLabel="Sign in" loadingLabel="Signing in…" onSubmit={onSubmit}>
				<input aria-label="Email" />
			</FormShell>,
		);

		fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("shows the error, the loading label and a disabled button, beside a secondary action", () => {
		const onSubmit = vi.fn<(event: React.SyntheticEvent<HTMLFormElement>) => void>();
		render(
			<FormShell
				error="Wrong password"
				isLoading
				submitLabel="Sign in"
				loadingLabel="Signing in…"
				submitClassName="h-11"
				onSubmit={onSubmit}
				secondaryAction={<button type="button">Cancel</button>}>
				<input aria-label="Email" />
			</FormShell>,
		);

		expect(screen.getByRole("alert").textContent).toContain("Wrong password");
		const submit = screen.getByRole("button", { name: /Signing in…/u });
		expect(submit).toHaveProperty("disabled", true);
		expect(submit.className).toContain("h-11");
		expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
	});
});
