// @vitest-environment jsdom
// The verification editor is editable only for a member whose ability grants UPDATE on KYB; the view itself has its
// own suite in the client package.
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const ability = vi.hoisted((): { canUpdateKyb: boolean } => ({ canUpdateKyb: false }));

vi.mock("@workspace/client/lib/contexts/authorization", () => ({
	useAbility: (): { readonly can: (action: string, subject: string) => boolean } => ({
		can: (action: string, subject: string): boolean => action === "UPDATE" && subject === "KYB" && ability.canUpdateKyb,
	}),
}));
vi.mock("@workspace/client/lib/contexts/tenancy/kyb/verification-view", () => ({
	MerchantKybVerificationView: ({ tenantSlug, canEdit }: { readonly tenantSlug: string; readonly canEdit: boolean }): React.JSX.Element => (
		<p>
			{tenantSlug}: {canEdit ? "editable" : "read-only"}
		</p>
	),
}));

const { MerchantKybVerificationEditor } = await import("@/contexts/tenancy/components/settings/merchant-kyb-verification-editor");

afterEach(() => {
	cleanup();
});

describe("MerchantKybVerificationEditor", () => {
	it.each([
		[true, "acme: editable"],
		[false, "acme: read-only"],
	])("lets a member edit only with UPDATE on KYB (%s)", (canUpdateKyb, shown) => {
		ability.canUpdateKyb = canUpdateKyb;
		render(<MerchantKybVerificationEditor tenantSlug="acme" />);

		expect(screen.getByText(shown)).toBeTruthy();
	});
});
