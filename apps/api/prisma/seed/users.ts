import type { Permission, PermissionAction, PermissionResource, Role, User } from "@prisma/client";
import type { AppLanguage } from "@workspace/shared";
import { DEMO_CUSTOMERS, PLATFORM_ACCOUNTS, type SeedAccount } from "@workspace/demo-accounts";
import * as bcrypt from "bcrypt";

import { prisma } from "./client";
import { upsertSeedGrant } from "./tenant-roles";
import { assignSeedRole } from "./rbac-audit";
import { requireRow } from "./require-row";
import { upsertLiveUserByEmail } from "./live-user";

/** Grace period before MFA enrollment is required for existing seed users. */
const MFA_ENROLLMENT_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

/** bcrypt cost the seed hashes demo passwords with (the API's default cost). */
const SEED_BCRYPT_ROUNDS = 10;

/**
 * How one fixed account is seeded: which login (from `@workspace/shared/demo-accounts`) and its account flags.
 *
 * **Design:** a value object pairing identity (the shared login) with seed-only state (ISP: the shared module
 * carries no seed flags; this file carries no credentials).
 */
interface FixedUserSeed {
	/** The fixed login (email, password, name). */
	readonly account: SeedAccount;
	/** Whether the account may sign in; `false` models a deactivated customer. */
	readonly isActive: boolean;
	/** Platform operator flag; only the superadmin carries it. */
	readonly isSuperAdmin: boolean;
	/** Marks the email verified so admin-panel operations pass `EmailVerifiedGuard`. */
	readonly emailVerified: boolean;
	/** The language the person chose (5.2); unset means English. */
	readonly locale?: AppLanguage;
}

/**
 * Every fixed platform account in seed order. The values come from the shared module (P-04); only the flags live
 * here.
 *
 * **Design:** a data table (OCP: a new fixed account is a new row, `createUsers` is unchanged).
 */
const FIXED_USERS: readonly FixedUserSeed[] = [
	// System accounts — verified so admin-panel ops pass EmailVerifiedGuard.
	{ account: PLATFORM_ACCOUNTS.superAdmin, isActive: true, isSuperAdmin: true, emailVerified: true },
	{ account: PLATFORM_ACCOUNTS.admin, isActive: true, isSuperAdmin: false, emailVerified: true },
	{ account: PLATFORM_ACCOUNTS.manager, isActive: true, isSuperAdmin: false, emailVerified: false },
	// The operations console's developer (ADR 068): Platform Developer role, nothing else of the admin panel.
	{ account: PLATFORM_ACCOUNTS.developer, isActive: true, isSuperAdmin: false, emailVerified: true },
	{ account: PLATFORM_ACCOUNTS.customer, isActive: true, isSuperAdmin: false, emailVerified: false },
	// Named demo customers.
	{ account: DEMO_CUSTOMERS.bishen, isActive: true, isSuperAdmin: false, emailVerified: true },
	{ account: DEMO_CUSTOMERS.alice, isActive: true, isSuperAdmin: false, emailVerified: false },
	{ account: DEMO_CUSTOMERS.bob, isActive: true, isSuperAdmin: false, emailVerified: false },
	// Reads the apps in Malay (enhancement 5.2).
	{ account: DEMO_CUSTOMERS.carol, isActive: true, isSuperAdmin: false, emailVerified: false, locale: "ms" },
	{ account: DEMO_CUSTOMERS.david, isActive: true, isSuperAdmin: false, emailVerified: false, locale: "zh-Hans" },
	// Deactivated.
	{ account: DEMO_CUSTOMERS.eve, isActive: false, isSuperAdmin: false, emailVerified: false },
	{ account: DEMO_CUSTOMERS.frank, isActive: true, isSuperAdmin: false, emailVerified: true },
	{ account: DEMO_CUSTOMERS.grace, isActive: true, isSuperAdmin: false, emailVerified: false, locale: "ta" },
	{ account: DEMO_CUSTOMERS.henry, isActive: true, isSuperAdmin: false, emailVerified: false },
	{ account: DEMO_CUSTOMERS.isla, isActive: true, isSuperAdmin: false, emailVerified: false },
	{ account: DEMO_CUSTOMERS.jack, isActive: true, isSuperAdmin: false, emailVerified: false },
];

/**
 * Which role each fixed account holds, by login.
 *
 * **Design:** a data table (OCP); the platform Manager role was retired (ADR 067), so its holder is an Admin.
 */
const FIXED_ROLE_ASSIGNMENTS: readonly { readonly account: SeedAccount; readonly role: string }[] = [
	{ account: PLATFORM_ACCOUNTS.superAdmin, role: "SuperAdmin" },
	{ account: PLATFORM_ACCOUNTS.admin, role: "Admin" },
	{ account: PLATFORM_ACCOUNTS.manager, role: "Admin" },
	{ account: PLATFORM_ACCOUNTS.developer, role: "Platform Developer" },
	{ account: PLATFORM_ACCOUNTS.customer, role: "User" },
	{ account: DEMO_CUSTOMERS.bishen, role: "User" },
	{ account: DEMO_CUSTOMERS.alice, role: "User" },
	{ account: DEMO_CUSTOMERS.bob, role: "User" },
	{ account: DEMO_CUSTOMERS.carol, role: "User" },
	{ account: DEMO_CUSTOMERS.david, role: "Admin" },
	{ account: DEMO_CUSTOMERS.eve, role: "User" },
	{ account: DEMO_CUSTOMERS.frank, role: "Admin" },
	{ account: DEMO_CUSTOMERS.grace, role: "User" },
	{ account: DEMO_CUSTOMERS.henry, role: "User" },
	{ account: DEMO_CUSTOMERS.isla, role: "User" },
	{ account: DEMO_CUSTOMERS.jack, role: "User" },
];

/**
 * Creates (or converges) every fixed platform account with a bcrypt-hashed password.
 *
 * Idempotent: an existing live row with the same email is updated in place, never duplicated. The superadmin's
 * GitHub link is not part of the written data, so a developer's real token survives every reseed.
 *
 * **How to use:** `const users = await createUsers();` once per seed run, before roles are assigned.
 * **Where to use:** the `development` and `platform-accounts` seed scenarios only.
 * **Design:** SRP — writes users only (roles: {@link assignRolesToUsers}); DIP — reads logins from the shared
 * module instead of owning them; OCP — driven by the `FIXED_USERS` table.
 *
 * @returns the upserted users, in `FIXED_USERS` order.
 */
export async function createUsers(): Promise<User[]> {
	const now: number = Date.now();
	const mfaEnrollmentDeadline: number = now + MFA_ENROLLMENT_GRACE_MS;
	const users: User[] = [];
	for (const seed of FIXED_USERS) {
		const emailVerifiedAt: number | null = seed.emailVerified ? now : null;
		const locale: AppLanguage = seed.locale ?? "en";
		const passwordHash: string = await bcrypt.hash(seed.account.password, SEED_BCRYPT_ROUNDS);
		const user = await upsertLiveUserByEmail(
			seed.account.email,
			{ fullName: seed.account.fullName, isActive: seed.isActive, isSuperAdmin: seed.isSuperAdmin, emailVerifiedAt, mfaEnrollmentDeadline, locale },
			{
				email: seed.account.email,
				passwordHash,
				fullName: seed.account.fullName,
				isActive: seed.isActive,
				isSuperAdmin: seed.isSuperAdmin,
				emailVerifiedAt,
				mfaEnrollmentDeadline,
				locale,
			},
		);
		users.push(user);
	}
	return users;
}

/**
 * Finds a seeded user by login, failing loudly when the seed order is wrong.
 *
 * **Design:** SRP — one lookup rule shared by both assignment steps (DRY).
 *
 * @throws when no user in `users` has the account's email.
 */
function userOf(users: readonly User[], account: SeedAccount): User {
	return requireRow(
		users.find((user) => user.email === account.email),
		`user ${account.email}`,
	);
}

/**
 * Assigns every fixed account its role, audited as the superadmin like the admin API does.
 *
 * **How to use:** `await assignRolesToUsers(await createUsers(), roles);`
 * **Where to use:** the seed scenarios, after roles exist.
 * **Design:** SRP — roles only; OCP — driven by `FIXED_ROLE_ASSIGNMENTS`.
 *
 * @throws when a listed user or role is missing.
 */
export async function assignRolesToUsers(users: User[], roles: Role[]): Promise<void> {
	const roleNamed = (name: string): Role =>
		requireRow(
			roles.find((role) => role.name === name),
			`role ${name}`,
		);
	// Staff and customer roles are assigned by the platform operator (the SuperAdmin), audited like the admin API does.
	const operator: User = userOf(users, PLATFORM_ACCOUNTS.superAdmin);
	for (const assignment of FIXED_ROLE_ASSIGNMENTS) {
		await assignSeedRole({
			userId: userOf(users, assignment.account).id,
			roleId: roleNamed(assignment.role).id,
			actorId: operator.id,
			action: "ROLE_ASSIGNED",
			scenario: "platform-accounts",
		});
	}
}

/**
 * Grants the two direct permissions the demo shows off (a grant beyond the holder's role).
 *
 * **How to use:** `await assignAdditionalPermissions(users, permissions);`
 * **Where to use:** the seed scenarios, after permissions exist.
 * **Design:** SRP — direct grants only; data-driven list (OCP).
 *
 * @throws when a listed user or GLOBAL permission row is missing.
 */
export async function assignAdditionalPermissions(users: User[], permissions: Permission[]): Promise<void> {
	// Permissions exist once per scope; direct grants target the GLOBAL row.
	const perm = (action: PermissionAction, resource: PermissionResource): Permission =>
		requireRow(
			permissions.find((p) => p.action === action && p.resource === resource && p.scope === "GLOBAL"),
			`permission ${action}:${resource} (GLOBAL)`,
		);

	const overrides = [
		// admin@ — role lacks DELETE:USER; demonstrates a direct permission grant.
		{ user: userOf(users, PLATFORM_ACCOUNTS.admin), permission: perm("DELETE", "USER") },
		// frank.miller@ — role lacks UPDATE:PROFILE (editing anyone's profile); demonstrates an elevated direct grant.
		{ user: userOf(users, DEMO_CUSTOMERS.frank), permission: perm("UPDATE", "PROFILE") },
	];

	for (const o of overrides) {
		// A platform grant (no tenant): permanent, from no one in particular (seeded).
		await upsertSeedGrant(prisma, {
			userId: o.user.id,
			permissionId: o.permission.id,
			tenantId: null,
			data: { effect: "ALLOW", locationId: null, expiresAt: null, grantedVia: null },
		});
	}
}
