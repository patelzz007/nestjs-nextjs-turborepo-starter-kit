import { LoginForm } from "@workspace/client/lib/contexts/identity/forms/login-form";
import { magicLinkTokenFrom } from "@workspace/client/lib/contexts/identity/forms/magic-link-token";
import * as React from "react";

import { ROUTES } from "@/lib/routes";

import { WebLoginAuthLayout } from "../../../contexts/identity/components/login-auth-layout";

export interface WebMagicLinkPageProps {
	readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * `/auth/magic-link?token=` — the page a magic-link email opens. The sign-in form redeems the token on mount and goes
 * on exactly as after a password (a second factor, a new-device code); a refused link leaves the form showing why.
 */
export default async function WebMagicLinkPage({ searchParams }: WebMagicLinkPageProps): Promise<React.JSX.Element> {
	const token = magicLinkTokenFrom(await searchParams);

	return (
		<WebLoginAuthLayout>
			<LoginForm redirectPath={ROUTES.dashboard.browse} {...(token === undefined ? {} : { magicLinkToken: token })} />
		</WebLoginAuthLayout>
	);
}
