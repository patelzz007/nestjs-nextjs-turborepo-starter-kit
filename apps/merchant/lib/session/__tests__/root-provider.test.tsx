// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useRequestScope } from "@/lib/session/request-scope";
import { MerchantRootProvider } from "@/lib/session/root-provider";

/** What the root hands the shared auth wrapper. */
interface AuthWrapperProps {
	readonly clientType: string;
	readonly shouldRedirectOnUnauthorized: () => boolean;
	readonly revalidateSessionEnabled: boolean;
	readonly requestHeaders: () => Readonly<Record<string, string>>;
	readonly children: React.ReactNode;
}

const route = vi.hoisted((): { pathname: string } => ({ pathname: "/t/acme-coffee/dashboard" }));
const wrapper = vi.hoisted(() => vi.fn<(props: AuthWrapperProps) => void>());

vi.mock("next/navigation", () => ({ usePathname: (): string => route.pathname }));
vi.mock("@workspace/client/lib/contexts/identity/session/client-auth-wrapper", () => ({
	ClientAuthWrapper: (props: AuthWrapperProps): React.JSX.Element => {
		wrapper(props);
		return <>{props.children}</>;
	},
}));

function wrapperProps(): AuthWrapperProps {
	const [props] = wrapper.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("the auth wrapper was not rendered");
	}
	return props;
}

/** Names a store scope, as the tenant layout's context provider does. */
function ScopeWriter(): React.JSX.Element {
	useRequestScope({ tenantId: "7f5f0f0e-7a53-4f5c-9d0a-0d6a6b8f2c11", locationId: null });
	return <p>page</p>;
}

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	route.pathname = "/t/acme-coffee/dashboard";
});

describe("MerchantRootProvider", () => {
	it("checks the session and sends a signed-out member to sign in on a portal page", () => {
		render(
			<MerchantRootProvider>
				<p>page</p>
			</MerchantRootProvider>,
		);

		expect(screen.getByText("page")).toBeTruthy();
		expect(wrapperProps()).toMatchObject({ clientType: "merchant", revalidateSessionEnabled: true });
		expect(wrapperProps().shouldRedirectOnUnauthorized()).toBe(true);
	});

	it("neither checks nor redirects on the sign-in and link pages", () => {
		route.pathname = "/auth/login";
		render(
			<MerchantRootProvider>
				<p>page</p>
			</MerchantRootProvider>,
		);

		expect(wrapperProps().revalidateSessionEnabled).toBe(false);
		expect(wrapperProps().shouldRedirectOnUnauthorized()).toBe(false);
	});

	it("sends the store the tenant layout chose on every API call", () => {
		render(
			<MerchantRootProvider>
				<ScopeWriter />
			</MerchantRootProvider>,
		);

		expect(wrapperProps().requestHeaders()).toMatchObject({ "X-Tenant-Id": "7f5f0f0e-7a53-4f5c-9d0a-0d6a6b8f2c11" });
	});
});
