// ============================================
// demo-account-list.ts — the seeded logins the sign-in screen offers
// ============================================
// The API's seed accounts (apps/api/prisma/seed), one per role worth trying on
// the phone. NEVER import this file directly: only `loadBundledDemoAccounts`
// (lib/env.ts) does, inside a branch Metro removes from a release bundle that
// was not built with `EXPO_PUBLIC_SHOW_DEMO_ACCOUNT=true` — together with this
// module, so these passwords never ship in a store build (ADR 042). It lives in
// lib/ because env.ts, the one file that may read the flag, imports it.

import { DEMO_CUSTOMERS, MERCHANT_ACCOUNTS, PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";

/** A one-tap seeded login: the button's label and the credentials it signs in with. */
export interface DemoAccount {
	readonly label: string;
	readonly email: string;
	readonly password: string;
}

/**
 * The seeded logins offered on the sign-in screen of a development or demo build; credentials come from
 * `@workspace/demo-accounts` (one source for the seed, the tests and every app).
 *
 * **How to use:** only `loadBundledDemoAccounts` (lib/env.ts) imports it.
 * **Where to use:** the sign-in screen's quick sign-in in a development or demo build; never in a store build.
 * **Design:** DIP — depends on the shared seed module instead of repeating its values; SRP — only adds labels.
 */
export const MOBILE_DEMO_ACCOUNTS: readonly DemoAccount[] = [
	{ label: "Super Admin", email: PLATFORM_ACCOUNTS.superAdmin.email, password: PLATFORM_ACCOUNTS.superAdmin.password },
	{ label: "Admin", email: PLATFORM_ACCOUNTS.admin.email, password: PLATFORM_ACCOUNTS.admin.password },
	{ label: "Manager", email: PLATFORM_ACCOUNTS.manager.email, password: PLATFORM_ACCOUNTS.manager.password },
	{ label: "KL Owner", email: MERCHANT_ACCOUNTS.klOwner.email, password: MERCHANT_ACCOUNTS.klOwner.password },
	{ label: "Melaka Owner", email: MERCHANT_ACCOUNTS.mlkOwner.email, password: MERCHANT_ACCOUNTS.mlkOwner.password },
	{ label: "KL Cashier", email: MERCHANT_ACCOUNTS.klCashier.email, password: MERCHANT_ACCOUNTS.klCashier.password },
	{ label: "Customer", email: PLATFORM_ACCOUNTS.customer.email, password: PLATFORM_ACCOUNTS.customer.password },
	// The developer's own test customer: opted in to offers by the seed, so broadcasts can be tried on it.
	// Its sign-in asks for the emailed code (Mailpit locally).
	{ label: "Bishen Patel", email: DEMO_CUSTOMERS.bishen.email, password: DEMO_CUSTOMERS.bishen.password },
];
