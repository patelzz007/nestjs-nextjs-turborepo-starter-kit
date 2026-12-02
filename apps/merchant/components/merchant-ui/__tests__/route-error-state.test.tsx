// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import MerchantTenantPageError from "@/app/t/[tenantSlug]/error";

afterEach((): void => {
	cleanup();
});

describe("MerchantTenantPageError", () => {
	it("shows a user-safe message with the support reference, never the error's own text, and retries", () => {
		const retry = vi.fn();
		const error = Object.assign(new Error("tenants.analytics failed during server render: HTTP 503"), { digest: "abc123" });
		render(<MerchantTenantPageError error={error} retry={retry} />);

		expect(screen.getByRole("alert").textContent).toContain("abc123");
		expect(screen.queryByText(/HTTP 503/u)).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(retry).toHaveBeenCalled();
	});

	it("leaves the support reference out when the failure has none", () => {
		render(<MerchantTenantPageError error={new Error("offline")} retry={vi.fn()} />);

		expect(screen.getByRole("alert").textContent).not.toContain("reference");
	});
});
