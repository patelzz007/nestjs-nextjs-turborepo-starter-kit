import { LoginForm } from "@workspace/client/lib/contexts/identity/forms/login-form";
import { oauthCallbackFrom } from "@kit/api-client/auth";
import { AuthLayout } from "@workspace/ui/components/auth-layout";
import { BRAND_NAME } from "@workspace/tokens";
import * as React from "react";

import { ROUTES } from "@/lib/routes";

export interface MerchantSocialCallbackPageProps {
	readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * `/auth/social/callback?state=&code=` — where a social sign-in provider sends a merchant back. The merchant sign-in
 * form finishes it (with `X-Client-Type: merchant`): a sign-in continues as after a password, landing on the store
 * entry; a link started from the account settings goes back there.
 */
export default async function MerchantSocialCallbackPage({ searchParams }: MerchantSocialCallbackPageProps): Promise<React.JSX.Element> {
	const socialCallback = oauthCallbackFrom(await searchParams);

	return (
		<AuthLayout
			brandName="Merchant Portal"
			tagline="Manage rewards, redemptions, and POS keys for your store."
			features={["Draft and publish rewards", "Track redemptions in real time", "Manage POS API keys securely"]}
			title="Merchant login"
			subtitle="Finishing your sign-in"
			copyright={BRAND_NAME}>
			<LoginForm
				mode="merchant"
				redirectPath={ROUTES.home}
				forgotPasswordHref={ROUTES.auth.forgotPassword}
				socialLinkedPath={ROUTES.account}
				{...(socialCallback === undefined ? {} : { socialCallback })}
			/>
		</AuthLayout>
	);
}
