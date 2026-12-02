// @vitest-environment jsdom
// The admin's auth bridge: on the sign-in pages it neither re-checks the session nor sends an unauthorized visitor
// away (they are where they should be); everywhere else it does both.
import { cleanup, render, screen } from "@testing-library/react";
import { LIST_SLOT_INDEX } from "@workspace/shared";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ROUTES } from "@/lib/routes";

import { AdminClientAuthWrapper } from "../admin-client-auth-wrapper";

interface WrapperProps {
	readonly clientType: string;
	readonly shouldRedirectOnUnauthorized: () => boolean;
	readonly revalidateSessionEnabled: boolean;
	readonly children: React.ReactNode;
}

const pathname = vi.hoisted((): { current: string } => ({ current: "/" }));
/** Records each render's props of the stand-in auth wrapper. */
const recordProps = vi.hoisted(() => vi.fn<(props: WrapperProps) => void>());

function ClientAuthWrapperProbe(props: WrapperProps): React.JSX.Element {
	recordProps(props);
	return <div>{props.children}</div>;
}

vi.mock("next/navigation", () => ({ usePathname: (): string => pathname.current }));
vi.mock("@workspace/client/lib/contexts/identity/session/client-auth-wrapper", () => ({ ClientAuthWrapper: ClientAuthWrapperProbe }));

afterEach((): void => {
	cleanup();
	recordProps.mockReset();
});

function renderAt(path: string): WrapperProps {
	pathname.current = path;
	render(
		<AdminClientAuthWrapper>
			<span>page</span>
		</AdminClientAuthWrapper>,
	);
	const props = recordProps.mock.lastCall?.at(LIST_SLOT_INDEX.first);
	if (props === undefined) {
		throw new Error("the bridge rendered no auth wrapper");
	}
	return props;
}

describe("AdminClientAuthWrapper", () => {
	it("re-checks the session and redirects an unauthorized visitor on an admin page", () => {
		const props = renderAt("/users");
		expect(screen.getByText("page")).toBeTruthy();
		expect(props.clientType).toBe("admin");
		expect(props.revalidateSessionEnabled).toBe(true);
		expect(props.shouldRedirectOnUnauthorized()).toBe(true);
	});

	it("does neither on a sign-in page", () => {
		const props = renderAt(ROUTES.auth.login);
		expect(props.revalidateSessionEnabled).toBe(false);
		expect(props.shouldRedirectOnUnauthorized()).toBe(false);
	});
});
