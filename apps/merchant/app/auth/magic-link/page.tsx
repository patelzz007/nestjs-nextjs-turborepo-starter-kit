import { LoginForm } from "@workspace/client/lib/contexts/identity/forms/login-form";
import { magicLinkTokenFrom } from "@workspace/client/lib/contexts/identity/forms/magic-link-token";
import { AuthLayout } from "@workspace/ui/components/auth-layout";
import { BRAND_NAME } from "@workspace/tokens";
import * as React from "react";

import { ROUTES } from "@/lib/routes";

export interface MerchantMagicLinkPageProps {
	readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * `/auth/magic-link?token=` — the page a merchant's magic-link email opens. The merchant sign-in form redeems the
 * token (with `X-Client-Type: merchant`) and continues as after a password, landing on the store entry.
 */
export default async function MerchantMagicLinkPage({ searchParams }: MerchantMagicLinkPageProps): Promise<React.JSX.Element> {
	const token = magicLinkTokenFrom(await searchParams);

	return (
		<AuthLayout
			brandName="Merchant Portal"
			tagline="Manage rewards, redemptions, and POS keys for your store."
			features={["Draft and publish rewards", "Track redemptions in real time", "Manage POS API keys securely"]}
			title="Merchant login"
			subtitle="Signing you in with your link"
			copyright={BRAND_NAME}>
			<LoginForm mode="merchant" redirectPath={ROUTES.home} forgotPasswordHref={ROUTES.auth.forgotPassword} {...(token === undefined ? {} : { magicLinkToken: token })} />
		</AuthLayout>
	);
}
