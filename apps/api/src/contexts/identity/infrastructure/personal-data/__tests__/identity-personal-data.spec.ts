import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import { ACCOUNT_ERASE_OPERATION } from "../../../../../platform/application/personal-data/personal-data-erasure.registry";
import { FakeCredentialCrypto, FixedClock, InMemoryIdentityStore, NOW, accountState, sessionState, userActor } from "../../../application/__tests__/fakes/identity.fakes";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object";
import { IdentityErasureGateway, IdentityPersonalDataEraser, OpenMfaRecoveryBlocker, tombstoneEmailOf } from "../identity-erasure";
import { IdentityPersonalDataExporter } from "../identity-personal-data.exporter";

const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const EMAIL = "ann@acme.test";
const SYSTEM_ACTOR: ActorContext = systemActor(ACCOUNT_ERASE_OPERATION, "job", null, "account erasure", null);

describe("IdentityErasureGateway", () => {
	const prisma = new RecordingPrisma();
	let store: InMemoryIdentityStore;
	let gateway: IdentityErasureGateway;

	beforeEach(() => {
		prisma.reset();
		store = new InMemoryIdentityStore();
		gateway = new IdentityErasureGateway(prisma.transactions(), store.uow, new FakeCredentialCrypto(), new FixedClock());
	});

	it("confirms the password of a live account only", async () => {
		const crypto = new FakeCredentialCrypto();
		prisma.answer("user.findFirst", { passwordHash: await crypto.hash("secret") }, { passwordHash: await crypto.hash("secret") }, null);

		await expect(gateway.confirmPassword(USER, "secret")).resolves.toBe(true);
		await expect(gateway.confirmPassword(USER, "wrong")).resolves.toBe(false);
		await expect(gateway.confirmPassword(USER, "secret")).resolves.toBe(false);
	});

	it("reads the email of a live account, and none for an erased one", async () => {
		prisma.answer("user.findFirst", { email: EMAIL }, null);

		await expect(gateway.emailOf(USER)).resolves.toBe(EMAIL);
		await expect(gateway.emailOf(USER)).resolves.toBeNull();
	});

	it("ends every session, signed by the acting person or by the system", async () => {
		store.sessions.seed(sessionState({ id: "s-1", userId: USER }));

		await gateway.endSessions(USER, userActor(ADMIN));
		await gateway.endSessions(USER, SYSTEM_ACTOR);

		expect(store.sessions.rows.get("s-1")).toMatchObject({ deletedBy: ADMIN });
		expect(store.eventNames()).toEqual(["identity.DeviceSessionsRevoked", "identity.DeviceSessionsRevoked"]);
	});

	it("turns the account into a tombstone with an unusable password, and skips an account already gone", async () => {
		store.accounts.seed(accountState({ id: USER, email: EmailAddress.of(EMAIL) }));

		await gateway.tombstone(USER, NOW, SYSTEM_ACTOR);
		await gateway.tombstone("33333333-3333-4333-8333-333333333333", NOW, SYSTEM_ACTOR);

		expect(store.accounts.rows.get(USER)).toMatchObject({ isActive: false });
		expect(store.eventNames()).toEqual(["identity.UserCredentialsChanged", "identity.DeviceSessionsRevoked"]);
		expect(tombstoneEmailOf(USER)).toBe(`erased+${USER}@erased.invalid`);
	});
});

describe("IdentityPersonalDataEraser", () => {
	it("removes the sign-in artefacts and empties the settings, counting every changed row", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("passwordResetToken.deleteMany", { count: 2 }).answer("refreshToken.updateMany", { count: 3 });

		const changed = await new IdentityPersonalDataEraser(prisma.transactions()).erase({ userId: USER, email: EMAIL, actor: SYSTEM_ACTOR });

		expect(changed).toBe(5);
		expect(prisma.argsOf("userPreference.updateMany")).toEqual([{ where: { userId: USER }, data: { isDeleted: true, value: {} } }]);
	});
});

describe("OpenMfaRecoveryBlocker", () => {
	it("blocks erasure while a recovery request is open", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("mfaRecoveryRequest.count", 1, 0);
		const blocker = new OpenMfaRecoveryBlocker(prisma.transactions());

		await expect(blocker.blockers(USER)).resolves.toHaveLength(1);
		await expect(blocker.blockers(USER)).resolves.toEqual([]);
	});
});

describe("IdentityPersonalDataExporter", () => {
	it("exports the profile, settings, devices and passkeys as JSON, counting each record", async () => {
		const prisma = new RecordingPrisma();
		prisma
			.answer(
				"user.findFirst",
				{
					id: USER,
					email: EMAIL,
					fullName: "Ann",
					phone: null,
					phoneVerifiedAt: null,
					emailVerifiedAt: BigInt(NOW),
					locale: "en",
					twoFactorEnabled: false,
					lastLoginAt: null,
					createdAt: BigInt(NOW),
				},
				null,
			)
			.answer("userPreference.findMany", [{ key: "theme", value: "dark", updatedAt: BigInt(NOW) }])
			.answer("refreshToken.findMany", [
				{
					clientType: "web",
					browserName: "Firefox",
					browserVersion: null,
					osName: null,
					osVersion: null,
					deviceType: null,
					deviceModel: null,
					deviceName: null,
					appVersion: null,
					signInMethod: "PASSWORD",
					ipAddress: null,
					lastIpAddress: null,
					locationCountry: null,
					locationRegion: null,
					locationCity: null,
					createdAt: BigInt(NOW),
					lastActiveAt: BigInt(NOW),
					expiresAt: BigInt(NOW),
					isDeleted: true,
				},
			])
			.answer("webAuthnCredential.findMany", [
				{ name: "Key", deviceType: "SINGLE_DEVICE", backedUp: false, transports: [], createdAt: BigInt(NOW), lastUsedAt: null, isDeleted: false },
			]);
		const exporter = new IdentityPersonalDataExporter(prisma.transactions());

		const full = await exporter.export({ userId: USER, actor: userActor(USER) });
		const withoutProfile = await exporter.export({ userId: USER, actor: userActor(USER) });

		expect(full).toMatchObject({
			records: 4,
			data: {
				profile: { email: EMAIL, emailVerifiedAt: NOW, phoneVerifiedAt: null, createdAt: NOW },
				settings: [{ key: "theme", value: "dark", updatedAt: NOW }],
				signedInDevices: [{ browserName: "Firefox", signedInAt: NOW, signedOut: true }],
				passkeys: [{ name: "Key", addedAt: NOW, lastUsedAt: null, removed: false }],
			},
		});
		expect(withoutProfile).toMatchObject({ records: 3, data: { profile: null } });
	});
});
