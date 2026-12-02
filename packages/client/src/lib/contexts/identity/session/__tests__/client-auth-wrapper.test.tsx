// @vitest-environment jsdom
// The Next.js bridge of the auth provider: leaving the session on the page already shown refreshes it; leaving for
// another page replaces the route, then refreshes once the navigation arrived (so server layouts render again).
import { cleanup, render } from "@testing-library/react";
import type { JSX, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { ClientAuthWrapper } from "../client-auth-wrapper";

interface WrapperMocks {
	pathname: string;
	leaveSession: ((url: string) => void) | null;
	readonly props: object[];
	readonly refresh: Mock<() => void>;
	readonly replace: Mock<(url: string) => void>;
}

const mocks = vi.hoisted((): WrapperMocks => ({ pathname: "/rewards", leaveSession: null, props: [], refresh: vi.fn<() => void>(), replace: vi.fn<(url: string) => void>() }));

vi.mock("next/navigation", () => ({ usePathname: (): string => mocks.pathname }));
vi.mock("../../../../navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ refresh: mocks.refresh, replace: mocks.replace }) }));
vi.mock("../../profile/profile-language-sync", () => ({ ProfileLanguageSync: (): null => null }));
vi.mock("../../index", () => ({
	AuthProvider: ({ children, leaveSession, ...props }: { readonly children: ReactNode; readonly leaveSession: (url: string) => void }): JSX.Element => {
		mocks.leaveSession = leaveSession;
		mocks.props.push(props);
		return <>{children}</>;
	},
}));

function wrapper(): JSX.Element {
	return (
		<ClientAuthWrapper clientType="web">
			<p>page</p>
		</ClientAuthWrapper>
	);
}

beforeEach((): void => {
	mocks.pathname = "/rewards";
	mocks.leaveSession = null;
	mocks.props.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("ClientAuthWrapper", () => {
	it("hands the provider its client type and the default sign-in redirect", () => {
		render(wrapper());

		expect(mocks.props.at(0)).toMatchObject({ clientType: "web", onUnauthorizedRedirect: "/auth/login" });
	});

	it("refreshes in place when the session ends on the page it leads to", () => {
		render(wrapper());

		mocks.leaveSession?.("/rewards?reason=signed-out");

		expect(mocks.refresh).toHaveBeenCalledTimes(1);
		expect(mocks.replace).not.toHaveBeenCalled();
	});

	it("navigates away, then refreshes once the new page arrived — not before", () => {
		const { rerender } = render(wrapper());

		mocks.leaveSession?.("/auth/login?redirect=%2Frewards");
		expect(mocks.replace).toHaveBeenCalledWith("/auth/login?redirect=%2Frewards");

		mocks.pathname = "/somewhere-else";
		rerender(wrapper());
		expect(mocks.refresh).not.toHaveBeenCalled();

		mocks.pathname = "/auth/login";
		rerender(wrapper());
		expect(mocks.refresh).toHaveBeenCalledTimes(1);
	});
});
