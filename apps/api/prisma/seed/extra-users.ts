import type { Role, User } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { GENERATED_ACCOUNT_PASSWORD } from "@workspace/demo-accounts";

import { prisma } from "./client";
import { upsertLiveUserByEmail } from "./live-user";
import { SEED_DEVICE_PROFILES, SEED_MOBILE_PROFILES, SEED_SESSION_LOCATIONS, seedSessionRow } from "./device-sessions";
import { daysAgo, daysFromNow, randomIpv4, sectionFaker } from "./helpers";
import { SEED_VOLUME } from "./volume";

/** How many additional demo users there are (P-06 volume); user N gets `user-NN@example.com` and a generated name. */
const EXTRA_USER_COUNT: number = SEED_VOLUME.extraUsers;

/** Email of the `index`-th additional demo user. */
function extraUserEmail(index: number): string {
	return `user-${String(index + 1).padStart(2, "0")}@example.com`;
}

/** Every account {@link generateAdditionalSeedData} owns — the seed's cleanup is scoped to these. */
export const EXTRA_SEED_USER_EMAILS: readonly string[] = Array.from({ length: EXTRA_USER_COUNT }, (_slot, index) => extraUserEmail(index));

/** The extra accounts before this position are active; the last {@link SEED_VOLUME}`.inactiveExtraUsers` are inactive. */
export const ACTIVE_EXTRA_USER_COUNT: number = SEED_VOLUME.extraUsers - SEED_VOLUME.inactiveExtraUsers;

/** The active extra accounts (the ones that can sign in, claim and redeem). */
export const ACTIVE_EXTRA_SEED_USER_EMAILS: readonly string[] = EXTRA_SEED_USER_EMAILS.slice(0, ACTIVE_EXTRA_USER_COUNT);

/** Additional seed data: the extra customer accounts (some inactive), each with a web and a mobile device session. */
export async function generateAdditionalSeedData(roles: Role[], userRole: Role): Promise<User[]> {
	const hash = (pw: string): Promise<string> => bcrypt.hash(pw, 10);
	const defaultPassword = await hash(GENERATED_ACCOUNT_PASSWORD);

	const createdUsers: User[] = [];
	const faker = sectionFaker("extra-users");

	for (const [i, email] of EXTRA_SEED_USER_EMAILS.entries()) {
		const isActive = i < ACTIVE_EXTRA_USER_COUNT;

		const fullName = faker.person.fullName();
		const u = await upsertLiveUserByEmail(email, { fullName, isActive }, { email, passwordHash: defaultPassword, fullName, isActive, isSuperAdmin: false });
		createdUsers.push(u);

		// Assign User role
		await prisma.userRole.upsert({
			where: { userId_roleId: { userId: u.id, roleId: userRole.id } },
			update: {},
			create: { userId: u.id, roleId: userRole.id },
		});

		// Two device sessions per user: the web app on a desktop and the mobile app.
		const desktopIp: string = randomIpv4(faker);
		const phoneIp: string = randomIpv4(faker);
		await prisma.refreshToken.createMany({
			data: [
				seedSessionRow({
					userId: u.id,
					tokenHash: `rt_${u.id}_d_${String(Date.now())}`,
					profile: SEED_DEVICE_PROFILES.webChromeMac,
					signInMethod: "PASSWORD_NEW_DEVICE_CODE",
					ipAddress: desktopIp,
					lastIpAddress: desktopIp,
					location: faker.helpers.arrayElement([...SEED_SESSION_LOCATIONS, null]),
					createdAt: daysAgo(faker.number.int({ min: 1, max: 6 })),
					lastActiveAt: daysAgo(faker.number.int({ min: 0, max: 1 })),
					expiresAt: daysFromNow(7),
				}),
				seedSessionRow({
					userId: u.id,
					tokenHash: `rt_${u.id}_m_${String(Date.now() + 1)}`,
					profile: faker.helpers.arrayElement(SEED_MOBILE_PROFILES),
					signInMethod: "PASSWORD",
					ipAddress: phoneIp,
					lastIpAddress: randomIpv4(faker),
					location: faker.helpers.arrayElement(SEED_SESSION_LOCATIONS),
					createdAt: daysAgo(faker.number.int({ min: 2, max: 6 })),
					lastActiveAt: daysAgo(faker.number.int({ min: 0, max: 1 })),
					expiresAt: daysFromNow(7),
				}),
			],
		});
	}

	return createdUsers;
}
