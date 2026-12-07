import { LoginForm, type DemoAccount } from "@workspace/client/lib/contexts/identity/forms/login-form";
import type { OAuthCallback } from "@kit/api-client/auth";
import Link from "next/link";

import { ROUTES } from "@/lib/routes";

import { AdminAuthLayout } from "@/contexts/identity/components/auth/admin-auth-layout";
import { appRoute } from "@workspace/client/lib/navigation/app-route";

export interface LoginViewProps {
	/** Safe, normalized in-app path to land on after a successful login (from `?redirect=`). */
	readonly redirectPath: string;
	/** Web app URL for the "returning to main website" footer link. */
	readonly webBaseUrl: string;
	/** Seeded demo logins to offer — empty outside development. */
	readonly demoAccounts: readonly DemoAccount[];
	/** The magic link the page was opened from (`/auth/magic-link?token=`): signed in with on mount. */
	readonly magicLinkToken?: string;
	/** What a social provider sent back (`/auth/social/callback?state=&code=`): finished on mount. */
	readonly socialCallback?: OAuthCallback;
}

export function LoginView({ redirectPath, webBaseUrl, demoAccounts, magicLinkToken, socialCallback }: LoginViewProps): React.JSX.Element {
	return (
		<AdminAuthLayout
			tagline="Manage users, roles, and permissions from one secure place."
			features={["Role-based access control", "Audit & activity logs", "Enterprise-grade security"]}
			title="Admin Login"
			subtitle="Sign in with your administrator credentials">
			{/* The form renders immediately — the proxy handles redirect for
			    authenticated users before the client JS even loads. */}
			<LoginForm
				mode="admin"
				redirectPath={redirectPath}
				{...(demoAccounts.length > 0 ? { demoAccounts } : {})}
				{...(magicLinkToken === undefined ? {} : { magicLinkToken })}
				{...(socialCallback === undefined ? {} : { socialCallback, socialLinkedPath: ROUTES.account.security })}
				footer={
					<p className="text-center text-xs text-balance text-muted-foreground">
						Returning to{" "}
						<Link href={appRoute(webBaseUrl)} className="font-medium text-primary underline-offset-4 hover:underline">
							main website
						</Link>
					</p>
				}
			/>
		</AdminAuthLayout>
	);
}
