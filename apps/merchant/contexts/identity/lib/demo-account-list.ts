// ============================================
// contexts/identity/lib/demo-account-list.ts -seeded merchant demo logins (server-only)
// ============================================
// The credentials of the accounts `prisma db seed` creates (apps/api/prisma/
// seed), offered as one-click logins in development only. `server-only` makes
// importing this from a Client Component a build error, and `demo-accounts.ts`
// loads it behind the shared development-only policy, so the passwords are
// never part of a browser bundle or a production build.

import "server-only";

import type { DemoAccount } from "@workspace/client/lib/contexts/identity/forms/login-form";
import { MERCHANT_ACCOUNTS, PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";

/**
 * The seeded logins offered on the merchant portal login page; credentials come from `@workspace/demo-accounts`.
 *
 * **How to use:** only `demo-accounts.ts` imports it, behind the development-only policy.
 * **Where to use:** the merchant login page's quick-login buttons in development; never in production code.
 * **Design:** DIP — depends on the shared seed module instead of repeating its values; SRP — only adds labels.
 */
export const MERCHANT_DEMO_ACCOUNTS: readonly DemoAccount[] = [
	{ label: "Super Admin", email: PLATFORM_ACCOUNTS.superAdmin.email, password: PLATFORM_ACCOUNTS.superAdmin.password },
	{ label: "KL Owner", email: MERCHANT_ACCOUNTS.klOwner.email, password: MERCHANT_ACCOUNTS.klOwner.password },
	{ label: "Melaka Owner", email: MERCHANT_ACCOUNTS.mlkOwner.email, password: MERCHANT_ACCOUNTS.mlkOwner.password },
	{ label: "KL Cashier", email: MERCHANT_ACCOUNTS.klCashier.email, password: MERCHANT_ACCOUNTS.klCashier.password },
];
