import { magicLinkTokenFrom } from "@workspace/client/lib/contexts/identity/forms/magic-link-token";

import { clientEnv } from "@/lib/env/env.client";
import { ROUTES } from "@/lib/routes";

import { LoginView } from "../login/login-view";

export interface AdminMagicLinkPageProps {
	readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * `/auth/magic-link?token=` — the page an admin's magic-link email opens. The admin sign-in form redeems the token
 * (with `X-Client-Type: admin`, so the panel's gate applies) and continues as after a password.
 */
export default async function AdminMagicLinkPage({ searchParams }: AdminMagicLinkPageProps): Promise<React.JSX.Element> {
	const token = magicLinkTokenFrom(await searchParams);

	return <LoginView redirectPath={ROUTES.home} webBaseUrl={clientEnv.NEXT_PUBLIC_WEB_URL} demoAccounts={[]} {...(token === undefined ? {} : { magicLinkToken: token })} />;
}
