import { LoginForm } from "@workspace/client/lib/contexts/identity/forms/login-form";
import { oauthCallbackFrom } from "@kit/api-client/auth";
import * as React from "react";

import { ROUTES } from "@/lib/routes";

import { WebLoginAuthLayout } from "../../../../contexts/identity/components/login-auth-layout";

export interface WebSocialCallbackPageProps {
	readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * `/auth/social/callback?state=&code=` — where a social sign-in provider sends the person back. The sign-in form
 * finishes it on mount: a sign-in goes on exactly as after a password (a second factor, a new-device code), a link
 * started from the account page goes back there, and a refusal leaves the form showing why.
 */
export default async function WebSocialCallbackPage({ searchParams }: WebSocialCallbackPageProps): Promise<React.JSX.Element> {
	const socialCallback = oauthCallbackFrom(await searchParams);

	return (
		<WebLoginAuthLayout>
			<LoginForm redirectPath={ROUTES.dashboard.browse} socialLinkedPath={ROUTES.dashboard.account} {...(socialCallback === undefined ? {} : { socialCallback })} />
		</WebLoginAuthLayout>
	);
}
