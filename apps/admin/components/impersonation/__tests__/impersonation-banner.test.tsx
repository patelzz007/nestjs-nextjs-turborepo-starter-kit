// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ImpersonationBanner } from "../impersonation-banner";

const permissions = vi.hoisted((): { isImpersonating: boolean | undefined } => ({ isImpersonating: undefined }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			auth: {
				permissions: {
					useQuery: (): object => ({ data: permissions.isImpersonating === undefined ? undefined : { data: { isImpersonating: permissions.isImpersonating } } }),
				},
			},
		},
	}),
}));

// The shared bar (its stop button and the refresh after it) has its own suite in @workspace/client.
vi.mock("@workspace/client/lib/contexts/identity/impersonation/impersonation-banner-bar", () => ({
	ImpersonationBannerBar: ({ message, links }: { readonly message: string; readonly links: React.ReactNode }): React.JSX.Element => (
		<div role="status">
			{message}
			{links}
		</div>
	),
}));

afterEach((): void => {
	cleanup();
	permissions.isImpersonating = undefined;
});

describe("ImpersonationBanner", () => {
	it("stays hidden until the permissions say an impersonation is on, and while one is not", () => {
		const { container, rerender } = render(<ImpersonationBanner />);
		expect(container.childElementCount).toBe(0);

		permissions.isImpersonating = false;
		rerender(<ImpersonationBanner />);
		expect(container.childElementCount).toBe(0);
	});

	it("warns while impersonating, with the other portals a tab away", () => {
		permissions.isImpersonating = true;
		render(<ImpersonationBanner />);

		expect(screen.getByText(/You are impersonating another user/u)).toBeTruthy();
		expect(screen.getByRole("link", { name: "Consumer portal" }).getAttribute("href")).toContain("http://localhost:3000");
		expect(screen.getByRole("link", { name: "Merchant portal" }).getAttribute("href")).toBe("http://localhost:3003");
	});
});
