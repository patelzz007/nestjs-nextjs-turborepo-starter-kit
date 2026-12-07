import type { User } from "@prisma/client";
import { DEMO_CUSTOMERS, PLATFORM_ACCOUNTS, type SeedAccount } from "@workspace/demo-accounts";

import type { ReferenceData } from "../reference-data";
import { requireRow } from "../require-row";
import { seedSignupReferralCodes } from "../signup-referrals";
import { assignAdditionalPermissions, assignRolesToUsers, createUsers } from "../users";
import { seedLog } from "../seed-log";

/** The superadmin's email; scenarios that need the operator look it up by this. */
export const PLATFORM_SUPERADMIN_EMAIL: string = PLATFORM_ACCOUNTS.superAdmin.email;

/** Width the credentials table pads each email to, so the passwords line up in the seed log. */
const CREDENTIAL_EMAIL_COLUMN = 26;
/** Width the credentials table pads each password to. */
const CREDENTIAL_PASSWORD_COLUMN = 16;

/**
 * The accounts the seed prints after a run, each with the note people need to choose one.
 *
 * **Design:** a data table (OCP: a new documented account is a new row).
 */
const DOCUMENTED_ACCOUNTS: readonly { readonly account: SeedAccount; readonly note: string }[] = [
	{ account: PLATFORM_ACCOUNTS.superAdmin, note: "isSuperAdmin · ENTERPRISE · email verified" },
	{ account: PLATFORM_ACCOUNTS.admin, note: "Admin role  · ENTERPRISE · email verified" },
	{ account: PLATFORM_ACCOUNTS.manager, note: "Admin role · PRO" },
	{ account: PLATFORM_ACCOUNTS.customer, note: "User role · FREE" },
	{ account: DEMO_CUSTOMERS.alice, note: "User role · PRO" },
	{ account: DEMO_CUSTOMERS.bob, note: "User role · PRO" },
	{ account: DEMO_CUSTOMERS.carol, note: "User role · FREE" },
	{ account: DEMO_CUSTOMERS.david, note: "Admin role · PRO" },
	{ account: DEMO_CUSTOMERS.eve, note: "User role · FREE · INACTIVE" },
	{ account: DEMO_CUSTOMERS.frank, note: "Admin role · ENTERPRISE" },
	{ account: DEMO_CUSTOMERS.grace, note: "User role · FREE" },
	{ account: DEMO_CUSTOMERS.henry, note: "User role · PRO" },
	{ account: DEMO_CUSTOMERS.isla, note: "User role · FREE" },
	{ account: DEMO_CUSTOMERS.jack, note: "User role · PRO" },
];

/**
 * What the platform-accounts scenario returns: every fixed user and the admin who acts in later steps.
 *
 * **Design:** a read-only result object (encapsulation).
 */
export interface PlatformAccounts {
	readonly users: User[];
	readonly adminUser: User;
}

/**
 * The documented platform test accounts (superadmin/admin/manager/user + demo users), their platform roles and direct
 * grants. Used by scenarios that need a working admin panel without the full development dataset.
 *
 * **How to use:** `const { users, adminUser } = await seedPlatformAccounts(reference);`
 * **Where to use:** seed scenarios only.
 * **Design:** Facade over the users seed steps (SRP: orders them; each step owns its rows).
 *
 * @throws when the admin account was not created.
 */
export async function seedPlatformAccounts(reference: ReferenceData): Promise<PlatformAccounts> {
	seedLog("Creating platform test accounts...");
	const users = await createUsers();
	await seedSignupReferralCodes(users);
	await assignRolesToUsers(users, reference.roles);
	await assignAdditionalPermissions(users, reference.permissions);
	seedLog(`✅ ${String(users.length)} platform test accounts`);

	const adminUser = requireRow(
		users.find((user) => user.email === PLATFORM_ACCOUNTS.admin.email),
		`user ${PLATFORM_ACCOUNTS.admin.email}`,
	);

	return { users, adminUser };
}

/**
 * Prints the documented accounts and passwords to the seed log, aligned in columns.
 *
 * **How to use:** call once at the end of a scenario.
 * **Where to use:** seed scenarios (development output only).
 * **Design:** SRP — formatting only; the values come from `@workspace/demo-accounts` (DIP).
 */
export function printPlatformAccountCredentials(): void {
	const lines: string[] = DOCUMENTED_ACCOUNTS.map(
		({ account, note }) => `${account.email.padEnd(CREDENTIAL_EMAIL_COLUMN)}/  ${account.password.padEnd(CREDENTIAL_PASSWORD_COLUMN)}(${note})`,
	);
	seedLog(`👤 Test accounts
──────────────────────────────────────────────
${lines.join("\n")}
`);
}
