// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ImpersonationBanner } from "@/components/impersonation/impersonation-banner";

const permissions = vi.hoisted((): { answer: object } => ({ answer: {} }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { auth: { permissions: { useQuery: (): object => permissions.answer } } } }),
}));
vi.mock("@workspace/client/lib/contexts/identity/impersonation/impersonation-banner-bar", () => ({
	ImpersonationBannerBar: ({ message }: { readonly message: string }): React.JSX.Element => <p role="status">{message}</p>,
}));

const MESSAGE = "Impersonation active — merchant actions run as the impersonated account.";

afterEach((): void => {
	cleanup();
});

describe("ImpersonationBanner", () => {
	it("trusts the server's reading until the session check answers", () => {
		permissions.answer = { data: undefined, isFetched: false };

		render(<ImpersonationBanner initialIsImpersonating />);
		expect(screen.getByRole("status").textContent).toBe(MESSAGE);
		cleanup();

		render(<ImpersonationBanner />);
		expect(screen.queryByRole("status")).toBeNull();
	});

	it("follows the session check once it has answered", () => {
		permissions.answer = { data: { data: { isImpersonating: true } }, isFetched: true };
		render(<ImpersonationBanner />);
		expect(screen.getByRole("status").textContent).toBe(MESSAGE);
		cleanup();

		permissions.answer = { data: { data: { isImpersonating: false } }, isFetched: true };
		render(<ImpersonationBanner initialIsImpersonating />);
		expect(screen.queryByRole("status")).toBeNull();
	});

	it("shows nothing when the check failed without an answer", () => {
		permissions.answer = { data: undefined, isFetched: true };

		render(<ImpersonationBanner initialIsImpersonating />);

		expect(screen.queryByRole("status")).toBeNull();
	});
});
