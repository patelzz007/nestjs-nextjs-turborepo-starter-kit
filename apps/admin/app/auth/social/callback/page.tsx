import { oauthCallbackFrom } from "@kit/api-client/auth";

import { clientEnv } from "@/lib/env/env.client";
import { ROUTES } from "@/lib/routes";

import { LoginView } from "../../login/login-view";

export interface AdminSocialCallbackPageProps {
	readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * `/auth/social/callback?state=&code=` — where a social sign-in provider sends an admin back. The admin sign-in form
 * finishes it (with `X-Client-Type: admin`, so the panel's gate applies): a sign-in continues as after a password, a
 * link started from the security settings goes back there.
 */
export default async function AdminSocialCallbackPage({ searchParams }: AdminSocialCallbackPageProps): Promise<React.JSX.Element> {
	const socialCallback = oauthCallbackFrom(await searchParams);

	return <LoginView redirectPath={ROUTES.home} webBaseUrl={clientEnv.NEXT_PUBLIC_WEB_URL} demoAccounts={[]} {...(socialCallback === undefined ? {} : { socialCallback })} />;
}
