// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { BreadcrumbStatus } from "@workspace/ui/components/breadcrumb-context";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import MerchantCommandPaletteClientOnly from "@/components/layout/merchant-command-palette.client-only";
import { MerchantTopbar } from "@/components/layout/merchant-topbar";
import { ROUTES, tenantRoutes } from "@/lib/routes";

/** What this app hands the shared header. */
interface ShellTopbarProps {
	readonly breadcrumbStatus: BreadcrumbStatus;
	readonly commandPalette: object;
	readonly notificationsHref: string;
}

const LOADING: BreadcrumbStatus = { kind: "loading" };
const shellTopbar = vi.hoisted(() => vi.fn<(props: ShellTopbarProps) => void>());
const tenant = vi.hoisted((): { slug: string | undefined } => ({ slug: "acme-coffee" }));

vi.mock("@workspace/client/lib/features/navigation/shell-topbar", () => ({
	ShellTopbar: (props: ShellTopbarProps): React.JSX.Element => {
		shellTopbar(props);
		return <header>shell</header>;
	},
}));
vi.mock("@/components/common/merchant-breadcrumb", () => ({ useMerchantBreadcrumb: (): { readonly status: BreadcrumbStatus } => ({ status: LOADING }) }));
vi.mock("@/contexts/tenancy/lib/tenant/use-tenant-slug", () => ({ useTenantSlug: (): string | undefined => tenant.slug }));

afterEach((): void => {
	cleanup();
	tenant.slug = "acme-coffee";
});

describe("MerchantTopbar", () => {
	it("hands the shared header the breadcrumb, the command palette and the store's inbox", () => {
		render(<MerchantTopbar />);

		const [props] = shellTopbar.mock.lastCall ?? [];
		expect(props?.breadcrumbStatus).toBe(LOADING);
		expect(props?.commandPalette).toBe(MerchantCommandPaletteClientOnly);
		expect(props?.notificationsHref).toBe(tenantRoutes("acme-coffee").notifications);
	});

	it("opens the entry inbox outside a store", () => {
		tenant.slug = undefined;
		render(<MerchantTopbar />);

		expect(shellTopbar.mock.lastCall?.at(0)?.notificationsHref).toBe(ROUTES.notifications);
	});
});
