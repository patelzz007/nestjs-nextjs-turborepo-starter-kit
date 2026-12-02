// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { MembershipRole } from "@workspace/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LeaveTenantCard } from "../leave-tenant-card";

const { roleHolder, nameHolder } = vi.hoisted(() => {
	const holder: { current: MembershipRole | undefined } = { current: undefined };
	const name: { current: string | undefined } = { current: "Acme Coffee" };
	return { roleHolder: holder, nameHolder: name };
});

vi.mock("next/navigation", () => ({ useRouter: (): object => ({ push: vi.fn() }) }));

vi.mock("@/features/tenant-context/facade", () => ({
	useActiveMembership: (): object => ({ membership: roleHolder.current === undefined ? undefined : { role: roleHolder.current }, isLoading: false }),
	useActiveTenantName: (): string | undefined => nameHolder.current,
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { tenants: { leaveTenant: { useMutation: (): object => ({ mutate: vi.fn(), isPending: false }) } } } }),
}));

function renderAs(role: MembershipRole | undefined): void {
	roleHolder.current = role;
	render(
		<QueryClientProvider client={new QueryClient()}>
			<LeaveTenantCard tenantSlug="acme-coffee" />
		</QueryClientProvider>,
	);
}

afterEach(() => {
	cleanup();
});

describe("LeaveTenantCard", () => {
	it.each(["MANAGER", "CASHIER", "CASHIER"] satisfies MembershipRole[])("offers a %s to leave", (role) => {
		renderAs(role);

		expect(screen.getByRole("button", { name: "Leave this tenant" })).toBeDefined();
	});

	it("names the store by its slug while its name is not loaded", () => {
		nameHolder.current = undefined;
		renderAs("MANAGER");
		fireEvent.click(screen.getByRole("button", { name: "Leave this tenant" }));

		expect(screen.getByText(/acme-coffee/u)).toBeDefined();
		nameHolder.current = "Acme Coffee";
	});

	it("never offers the owner or a non-member to leave", () => {
		renderAs("OWNER");
		expect(screen.queryByRole("button")).toBeNull();
		cleanup();

		renderAs(undefined);
		expect(screen.queryByRole("button")).toBeNull();
	});
});
