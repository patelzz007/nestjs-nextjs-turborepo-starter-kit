import { createHash } from "node:crypto";

import type { MfaRecoveryRequestStatus, Prisma, SupportAccessGrantStatus, User } from "@prisma/client";
import { API_VERSION_PREFIX, BACKUP_CODE_CHARSET, BACKUP_CODE_COUNT, BACKUP_CODE_LENGTH, DAY_MS } from "@workspace/shared";

import { getApiConfig } from "../../src/config/api-config";
import { TypedConfigService } from "../../src/config/typed-config.service";
import { IMPERSONATION_TOKEN_TTL_SECONDS, ImpersonationAuditAction } from "../../src/contexts/identity/domain/aggregates/impersonation-session.aggregate";
import { MfaRecoveryAuditAction } from "../../src/contexts/identity/domain/aggregates/mfa-recovery-request.aggregate";
import { WEB_AUTHN_CHALLENGE_TTL_MS } from "../../src/contexts/identity/domain/aggregates/web-authn-challenge.aggregate";
import { CryptoService } from "../../src/contexts/identity/infrastructure/security/crypto.service";
import { SecretEncryptionService } from "../../src/contexts/identity/infrastructure/security/secret-encryption.service";
import { revokedBySystem, revokedByUser, type SessionRevoker } from "../../src/contexts/identity/domain/value-objects/session-revoker.value-object";
import { prisma } from "./client";
import { uuid } from "./seed-uuid";
import { SEED_DEVICE_PROFILES, seedSessionRow, type SeedDeviceProfile, type SeedSession } from "./device-sessions";
import { daysAgo } from "./helpers";
import { entry, NO_MACHINE_PRINCIPAL } from "./http-audit";
import { requireRow } from "./require-row";
import { toAuditLogCreateInput } from "../../src/platform/infrastructure/audit/audit-log.mapper";
import { toAuditPayload } from "../../src/platform/infrastructure/audit/http-audit-entry";

// ---------------------------------------------------------------------------
// Account security — every auth/session table and column, written through the
// app's own invariants:
//   • TOTP secrets encrypted with the app's `SecretEncryptionService` (AES-GCM,
//     the real key ring and AAD context), backup codes / refresh tokens /
//     password history hashed with the app's `CryptoService` (bcrypt).
//   • An ENDED SuperAdmin impersonation session with START/STOP audit rows.
//   • A COMPLETED MFA recovery the SuperAdmin filed while impersonating the
//     user — every transition audited with the real actor, correlation id,
//     client and impersonator; the recovered account's backup codes
//     soft-deleted (deletedBy = approving admin), never removed.
//   • An MFA-enrolled user (live + used backup codes, a live and a consumed
//     login challenge, last TOTP step, passkeys — a synced one, a security key
//     and a removed one — and a WebAuthn challenge of every purpose, ADR 080), a user mid-enrollment (pending setup),
//     a locked-out user, password history, device sessions in the mobile and
//     merchant apps (one rotated) and a revoked session per `deletedBy` path.
//   • Support-access grants in every lifecycle state with their tenant
//     audit rows under the tenant's active policy version.
//
// Scenario-independent: each scenario passes its own cast; every row id is
// derived from the cast's namespace + a stable key, and rows are UPSERTED, so
// re-running converges instead of duplicating.
// ---------------------------------------------------------------------------

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

/** TOTP period (RFC 6238 default, as the app verifies). */
const TOTP_PERIOD_SECONDS = 30;
/** Bytes of a TOTP secret (160 bits, RFC 4226 recommendation). */
const TOTP_SECRET_BYTES = 20;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BASE32_BITS_PER_CHAR = 5;
const BITS_PER_BYTE = 8;
/** Lifetimes mirroring the services that create these rows. */
const LOGIN_CHALLENGE_TTL_MS = 10 * MINUTE_MS;
const PENDING_SETUP_TTL_MS = 15 * MINUTE_MS;
const LOCK_DURATION_MS = 15 * MINUTE_MS;
/** Authenticator models (AAGUIDs) as their makers publish them, so the seeded passkeys name real kinds of device. */
const GOOGLE_PASSWORD_MANAGER_AAGUID = "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4";
const ICLOUD_KEYCHAIN_AAGUID = "fbfc3007-154e-4ecc-8c0b-6e020557d7bd";
const YUBIKEY_5_AAGUID = "cb69481e-8ff7-4039-93ec-0a2729a154a8";

/**
 * UUIDs in the seed that are NOT row ids: authenticator model numbers fixed by their makers (FIDO metadata), which
 * cannot be UUID v7. The seed-id test skips exactly these values; every row id must still be v7.
 */
export const PUBLISHED_AUTHENTICATOR_AAGUIDS: readonly string[] = [GOOGLE_PASSWORD_MANAGER_AAGUID, ICLOUD_KEYCHAIN_AAGUID, YUBIKEY_5_AAGUID];
/** A security key counts its signatures; a synced passkey reports 0 every time. */
const SECURITY_KEY_SIGNATURE_COUNT = 37;
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const MFA_RECOVERY_DELAY_MS = DAY_MS;
const IMPERSONATION_TTL_MS = IMPERSONATION_TOKEN_TTL_SECONDS * SECOND_MS;
/** How long the seeded impersonation lasted before the admin stopped it. */
const IMPERSONATION_DURATION_MS = 6 * MINUTE_MS;
/** How many of the enrolled user's backup codes were already used at login. */
const USED_BACKUP_CODE_COUNT = 2;
const SUPPORT_GRANT_DURATION_MS = 2 * HOUR_MS;
/** Demo request number (`entry()`, http-audit.ts) of the SuperAdmin's tenant read under the active support grant. */
const SUPPORT_GRANT_TENANT_READ_REQUEST = 12;

const SUPPORT_IP = "203.0.113.24";
const SUPPORT_USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const USER_IP = "198.51.100.73";
/** The network the MFA user's devices refreshed from most recently. */
const SECOND_USER_IP = "203.0.113.41";
// const USER_AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

/** The tenant a scenario seeds support-access grants for. */
export interface SupportAccessSeedTarget {
	readonly tenantId: string;
	/** An active OWNER of the tenant — the tenant-side approver. */
	readonly owner: User;
}

/** Who plays which part in a scenario's account-security history. */
export interface AccountSecurityCast {
	/** Namespace of every deterministic row id — one per scenario. */
	readonly namespace: string;
	readonly superAdmin: User;
	/** Filed an MFA recovery (through the SuperAdmin's impersonation session) that was completed. */
	readonly recoveredUser: User;
	/** MFA enrolled: encrypted secret, backup codes, login challenges, rotated session. */
	readonly mfaUser: User;
	/** Mid-enrollment: an unconfirmed pending setup. */
	readonly enrollingUser: User;
	/** Locked out after too many failed logins. */
	readonly lockedUser: User;
	readonly supportAccess: SupportAccessSeedTarget;
}

export interface AccountSecuritySeedSummary {
	readonly impersonationSessions: number;
	readonly mfaRecoveryRequests: number;
	readonly backupCodes: number;
	readonly loginChallenges: number;
	/** The MFA user's passkeys, the removed one included (ADR 080). */
	readonly passkeys: number;
	readonly pendingSetups: number;
	readonly passwordHistoryRows: number;
	readonly supportAccessGrants: number;
	/** Seed-only credentials so a developer can sign in as the MFA user. */
	readonly mfaUserTotpSecret: string;
	readonly mfaUserUnusedBackupCode: string;
}

/** A create input whose id is known (the upsert key). */
type WithId<T> = T & { readonly id: string };

/** RFC 4648 base32 (no padding) — the encoding authenticator apps expect. */
function toBase32(bytes: Buffer): string {
	let bits = 0;
	let value = 0;
	let output = "";
	for (const byte of bytes) {
		value = (value << BITS_PER_BYTE) | byte;
		bits += BITS_PER_BYTE;
		while (bits >= BASE32_BITS_PER_CHAR) {
			output += BASE32_ALPHABET.charAt((value >>> (bits - BASE32_BITS_PER_CHAR)) & (BASE32_ALPHABET.length - 1));
			bits -= BASE32_BITS_PER_CHAR;
		}
	}
	if (bits > 0) {
		output += BASE32_ALPHABET.charAt((value << (BASE32_BITS_PER_CHAR - bits)) & (BASE32_ALPHABET.length - 1));
	}
	return output;
}

/**
 * Seeds the account-security cast. Collaborators are the app's own services,
 * constructed from the validated API config, so every secret is produced the
 * way production produces it.
 */
/** Seeded revocations that bump the account's `tokenVersion` (every session of the account ends with them). */
const TOKEN_VERSION_BUMPING_REVOCATIONS: ReadonlySet<string> = new Set<string>([
	"refresh-revoked-admin",
	"refresh-revoked-reuse",
	"refresh-revoked-logout-all",
	"refresh-revoked-rbac",
]);

export class AccountSecuritySeeder {
	private readonly crypto: CryptoService;
	private readonly secrets: SecretEncryptionService;

	public constructor(private readonly cast: AccountSecurityCast) {
		const config = new TypedConfigService(getApiConfig());
		this.crypto = new CryptoService(config);
		this.secrets = new SecretEncryptionService(config);
	}

	public async seed(): Promise<AccountSecuritySeedSummary> {
		const now: number = Date.now();
		const impersonation = await this.seedRecoveryUnderImpersonation(now);
		const mfa = await this.seedEnrolledMfaUser(now);
		const passkeys: number = await this.seedPasskeys(now);
		await this.seedEnrollingUser(now);
		await this.seedLockedUser(now);
		const passwordHistoryRows: number = await this.seedPasswordHistory();
		const supportAccessGrants: number = await this.seedSupportAccess(now);
		const openRecoveryRequests: number = await this.seedOpenRecoveryRequests(now);
		return {
			impersonationSessions: impersonation,
			mfaRecoveryRequests: 1 + openRecoveryRequests,
			backupCodes: BACKUP_CODE_COUNT * 2,
			loginChallenges: 3,
			passkeys,
			pendingSetups: 1,
			passwordHistoryRows,
			supportAccessGrants,
			mfaUserTotpSecret: mfa.totpSecret,
			mfaUserUnusedBackupCode: mfa.unusedBackupCode,
		};
	}

	private id(key: string): string {
		return uuid.uuidFor(this.cast.namespace, key);
	}

	/** Deterministic secret material for `purpose` — stable across re-seeds of the same cast. */
	private material(purpose: string): Buffer {
		return createHash("sha256").update(`${this.cast.namespace}:${purpose}`).digest();
	}

	private totpSecret(user: User): string {
		return toBase32(this.material(`totp:${user.id}`).subarray(0, TOTP_SECRET_BYTES));
	}

	private backupCodes(user: User): string[] {
		const codes: string[] = [];
		for (let index = 0; index < BACKUP_CODE_COUNT; index += 1) {
			const bytes = this.material(`backup:${user.id}:${String(index)}`).subarray(0, BACKUP_CODE_LENGTH);
			codes.push([...bytes].map((byte: number) => BACKUP_CODE_CHARSET.charAt(byte % BACKUP_CODE_CHARSET.length)).join(""));
		}
		return codes;
	}

	/** Backup codes are only hashed when first seeded: re-seeding keeps the stored hashes. */
	private async upsertBackupCodes(
		user: User,
		key: string,
		state: { readonly createdAt: number; readonly usedCount: number; readonly deletedAt: number | null; readonly deletedBy: string | null },
	): Promise<string[]> {
		const codes = this.backupCodes(user);
		for (const [index, code] of codes.entries()) {
			const id = this.id(`${key}-${String(index)}`);
			const lifecycle = {
				usedAt: index < state.usedCount ? state.createdAt + (index + 1) * DAY_MS : null,
				isDeleted: state.deletedAt !== null,
				deletedAt: state.deletedAt,
				deletedBy: state.deletedBy,
			};
			const existing = await prisma.backupCode.findUnique({ where: { id }, select: { id: true } });
			if (existing === null) {
				await prisma.backupCode.create({ data: { id, userId: user.id, codeHash: await this.crypto.hash(code), createdAt: state.createdAt, ...lifecycle } });
			} else {
				await prisma.backupCode.update({ where: { id }, data: lifecycle });
			}
		}
		return codes;
	}

	/**
	 * The user lost their phone and called support: the SuperAdmin impersonated
	 * them to file the MFA recovery (requester of record = the user, the
	 * impersonator recorded on the audit row), stopped impersonating, approved
	 * the request a day later, and the scheduled unlock completed it.
	 */
	private async seedRecoveryUnderImpersonation(now: number): Promise<number> {
		const { superAdmin, recoveredUser } = this.cast;
		const sessionId = this.id("impersonation-session-1");
		const requestId = this.id("mfa-recovery-request-1");
		const startedAt = now - 10 * DAY_MS;
		const requestedAt = startedAt + 2 * MINUTE_MS;
		const endedAt = startedAt + IMPERSONATION_DURATION_MS;
		const reviewedAt = now - 9 * DAY_MS;
		const completedAt = reviewedAt + MFA_RECOVERY_DELAY_MS;

		const session: Omit<Prisma.ImpersonationSessionUncheckedCreateInput, "id"> = {
			impersonatorId: superAdmin.id,
			targetUserId: recoveredUser.id,
			startedAt,
			expiresAt: startedAt + IMPERSONATION_TTL_MS,
			endedAt,
			endedBy: superAdmin.id,
			endReason: "STOPPED",
			ipAddress: SUPPORT_IP,
			userAgent: SUPPORT_USER_AGENT,
			// A customer with no tenant membership: no support grant is needed (D21).
			supportAccessGrantIds: [],
			createdAt: startedAt,
			updatedAt: endedAt,
		};
		await prisma.impersonationSession.upsert({ where: { id: sessionId }, create: { id: sessionId, ...session }, update: session });

		const impersonationAudit = (key: string, action: string, at: number): WithId<Prisma.ImpersonationAuditLogUncheckedCreateInput> => ({
			id: this.id(key),
			impersonatorId: superAdmin.id,
			targetUserId: recoveredUser.id,
			sessionId,
			action,
			ipAddress: SUPPORT_IP,
			userAgent: SUPPORT_USER_AGENT,
			createdAt: at,
		});
		for (const row of [
			impersonationAudit("impersonation-audit-start", ImpersonationAuditAction.START, startedAt),
			impersonationAudit("impersonation-audit-stop", ImpersonationAuditAction.STOP, endedAt),
		]) {
			// Append-only (UPDATE is withheld from app_runtime): a re-run keeps the row as first written.
			await prisma.impersonationAuditLog.upsert({ where: { id: row.id }, create: row, update: {} });
		}

		// The recovered account's codes: issued at enrollment, soft-deleted by the completed recovery.
		await this.upsertBackupCodes(recoveredUser, "recovered-backup-code", {
			createdAt: now - 90 * DAY_MS,
			usedCount: 1,
			deletedAt: completedAt,
			deletedBy: superAdmin.id,
		});

		const request: Omit<Prisma.MfaRecoveryRequestUncheckedCreateInput, "id"> = {
			userId: recoveredUser.id,
			status: "COMPLETED",
			requestedAt,
			reviewedBy: superAdmin.id,
			reviewedAt,
			scheduledUnlockAt: completedAt,
			completedAt,
			notes: "Lost authenticator device; identity verified by video call against government ID.",
			createdAt: requestedAt,
			updatedAt: completedAt,
		};
		await prisma.mfaRecoveryRequest.upsert({ where: { id: requestId }, create: { id: requestId, ...request }, update: request });

		const recoveryAudit = (
			key: string,
			action: string,
			actorUserId: string,
			transition: { readonly from: MfaRecoveryRequestStatus | null; readonly to: MfaRecoveryRequestStatus },
			at: number,
			client: { readonly ip: string; readonly userAgent: string; readonly impersonatorId: string | null } | null,
		): WithId<Prisma.MfaRecoveryAuditLogUncheckedCreateInput> => ({
			id: this.id(key),
			requestId,
			subjectUserId: recoveredUser.id,
			actorUserId,
			action,
			fromStatus: transition.from,
			toStatus: transition.to,
			// HTTP-driven transitions carry the request's correlation id and client; the scheduled unlock runs outside a request.
			correlationId: client === null ? null : this.id(`${key}:correlation`).replaceAll("-", "").slice(0, 21),
			impersonatorId: client?.impersonatorId ?? null,
			ipAddress: client?.ip ?? null,
			userAgent: client?.userAgent ?? null,
			createdAt: at,
		});
		const auditRows: WithId<Prisma.MfaRecoveryAuditLogUncheckedCreateInput>[] = [
			// Filed while impersonating: actor = the user (sub), impersonator = the SuperAdmin.
			recoveryAudit("mfa-audit-requested", MfaRecoveryAuditAction.REQUESTED, recoveredUser.id, { from: null, to: "PENDING" }, requestedAt, {
				ip: SUPPORT_IP,
				userAgent: SUPPORT_USER_AGENT,
				impersonatorId: superAdmin.id,
			}),
			recoveryAudit("mfa-audit-approved", MfaRecoveryAuditAction.APPROVED, superAdmin.id, { from: "PENDING", to: "APPROVED" }, reviewedAt, {
				ip: SUPPORT_IP,
				userAgent: SUPPORT_USER_AGENT,
				impersonatorId: null,
			}),
			recoveryAudit("mfa-audit-completed", MfaRecoveryAuditAction.COMPLETED, superAdmin.id, { from: "APPROVED", to: "COMPLETED" }, completedAt, null),
		];
		for (const row of auditRows) {
			// Append-only (UPDATE is withheld from app_runtime): a re-run keeps the row as first written.
			await prisma.mfaRecoveryAuditLog.upsert({ where: { id: row.id }, create: row, update: {} });
		}
		return 1;
	}

	/**
	 * Recovery requests still open or decided against (P-07: every request status): the MFA user's waiting for review,
	 * an impostor's for the locked account turned down, and the enrolling user's approved and waiting out the delay.
	 *
	 * **How to use:** `await this.seedOpenRecoveryRequests(now)` from {@link seed}; returns how many it wrote.
	 * **Where to use:** the account-security scenario only.
	 * **Design:** a data table of requests and their audited transitions (OCP), written the way the aggregate records them.
	 */
	private async seedOpenRecoveryRequests(now: number): Promise<number> {
		const { superAdmin, mfaUser, lockedUser, enrollingUser } = this.cast;
		const requests: readonly {
			readonly key: string;
			readonly user: User;
			readonly status: MfaRecoveryRequestStatus;
			readonly requestedAt: number;
			readonly reviewedAt: number | null;
			readonly notes: string | null;
		}[] = [
			{ key: "mfa-recovery-pending", user: mfaUser, status: "PENDING", requestedAt: now - 3 * HOUR_MS, reviewedAt: null, notes: null },
			{
				key: "mfa-recovery-denied",
				user: lockedUser,
				status: "DENIED",
				requestedAt: now - 4 * DAY_MS,
				reviewedAt: now - 3 * DAY_MS,
				notes: "Caller could not answer the account's security questions; the real owner confirmed they never asked.",
			},
			{
				key: "mfa-recovery-approved",
				user: enrollingUser,
				status: "APPROVED",
				requestedAt: now - DAY_MS,
				reviewedAt: now - 20 * HOUR_MS,
				notes: "Old phone stolen; identity verified by video call.",
			},
		];
		for (const request of requests) {
			const requestId = this.id(request.key);
			const row: Omit<Prisma.MfaRecoveryRequestUncheckedCreateInput, "id"> = {
				userId: request.user.id,
				status: request.status,
				requestedAt: request.requestedAt,
				reviewedBy: request.reviewedAt === null ? null : superAdmin.id,
				reviewedAt: request.reviewedAt,
				scheduledUnlockAt: request.status === "APPROVED" && request.reviewedAt !== null ? request.reviewedAt + MFA_RECOVERY_DELAY_MS : null,
				completedAt: null,
				notes: request.notes,
				createdAt: request.requestedAt,
				updatedAt: request.reviewedAt ?? request.requestedAt,
			};
			await prisma.mfaRecoveryRequest.upsert({ where: { id: requestId }, create: { id: requestId, ...row }, update: row });
			const requested: WithId<Prisma.MfaRecoveryAuditLogUncheckedCreateInput> = {
				id: this.id(`${request.key}:requested`),
				requestId,
				subjectUserId: request.user.id,
				actorUserId: request.user.id,
				action: MfaRecoveryAuditAction.REQUESTED,
				fromStatus: null,
				toStatus: "PENDING",
				correlationId: this.id(`${request.key}:requested:correlation`).replaceAll("-", "").slice(0, 21),
				impersonatorId: null,
				ipAddress: USER_IP,
				userAgent: SUPPORT_USER_AGENT,
				createdAt: request.requestedAt,
			};
			const decided: WithId<Prisma.MfaRecoveryAuditLogUncheckedCreateInput> | null =
				request.reviewedAt === null
					? null
					: {
							id: this.id(`${request.key}:decided`),
							requestId,
							subjectUserId: request.user.id,
							actorUserId: superAdmin.id,
							action: request.status === "DENIED" ? MfaRecoveryAuditAction.DENIED : MfaRecoveryAuditAction.APPROVED,
							fromStatus: "PENDING",
							toStatus: request.status,
							correlationId: this.id(`${request.key}:decided:correlation`).replaceAll("-", "").slice(0, 21),
							impersonatorId: null,
							ipAddress: SUPPORT_IP,
							userAgent: SUPPORT_USER_AGENT,
							createdAt: request.reviewedAt,
						};
			for (const audit of decided === null ? [requested] : [requested, decided]) {
				await prisma.mfaRecoveryAuditLog.upsert({ where: { id: audit.id }, create: audit, update: {} });
			}
		}
		return requests.length;
	}

	/** A fully enrolled user: encrypted TOTP secret, backup codes (some used), login challenges, sessions. */
	private async seedEnrolledMfaUser(now: number): Promise<{ readonly totpSecret: string; readonly unusedBackupCode: string }> {
		const { mfaUser } = this.cast;
		const totpSecret = this.totpSecret(mfaUser);
		const enrolledAt = now - 60 * DAY_MS;
		const lastLoginAt = now - 2 * HOUR_MS;

		const current = await prisma.user.findUniqueOrThrow({ where: { id: mfaUser.id }, select: { twoFactorEnabled: true } });
		if (!current.twoFactorEnabled) {
			const encrypted = this.secrets.encrypt(totpSecret, "totp-secret");
			await prisma.user.update({
				where: { id: mfaUser.id },
				data: {
					twoFactorEnabled: true,
					twoFactorSecretCiphertext: encrypted.ciphertext,
					twoFactorSecretIv: encrypted.iv,
					twoFactorSecretKeyVersion: encrypted.keyVersion,
				},
			});
		}
		await prisma.user.update({
			where: { id: mfaUser.id },
			data: {
				twoFactorLastTotpStep: BigInt(Math.floor(lastLoginAt / SECOND_MS / TOTP_PERIOD_SECONDS)),
				mfaEnrolledAt: enrolledAt,
				mfaAssuredAt: lastLoginAt,
				lastLoginAt,
			},
		});

		const codes = await this.upsertBackupCodes(mfaUser, "mfa-user-backup-code", {
			createdAt: enrolledAt,
			usedCount: USED_BACKUP_CODE_COUNT,
			deletedAt: null,
			deletedBy: null,
		});

		// A consumed login challenge (yesterday's sign-in) and a live one (sign-in in progress).
		const challenges: WithId<Prisma.TwoFactorLoginChallengeUncheckedCreateInput>[] = [
			{
				id: this.id("login-challenge-consumed"),
				userId: mfaUser.id,
				purpose: "LOGIN",
				clientType: "web",
				deviceInfo: "Safari on iOS",
				ipAddress: USER_IP,
				attemptCount: 1,
				consumedAt: lastLoginAt,
				expiresAt: lastLoginAt - MINUTE_MS + LOGIN_CHALLENGE_TTL_MS,
				createdAt: lastLoginAt - MINUTE_MS,
			},
			{
				id: this.id("login-challenge-live"),
				userId: mfaUser.id,
				purpose: "LOGIN",
				clientType: "web",
				deviceInfo: "Chrome on Windows",
				ipAddress: USER_IP,
				attemptCount: 0,
				consumedAt: null,
				expiresAt: now + LOGIN_CHALLENGE_TTL_MS,
				createdAt: now,
			},
			// Last month's authenticator change: the rotation asked for the current code before the new secret took over.
			{
				id: this.id("login-challenge-rotate"),
				userId: mfaUser.id,
				purpose: "ROTATE",
				clientType: "web",
				deviceInfo: "Safari on iOS",
				ipAddress: USER_IP,
				attemptCount: 1,
				consumedAt: now - 30 * DAY_MS,
				expiresAt: now - 30 * DAY_MS - MINUTE_MS + LOGIN_CHALLENGE_TTL_MS,
				createdAt: now - 30 * DAY_MS - MINUTE_MS,
			},
		];
		for (const challenge of challenges) {
			await prisma.twoFactorLoginChallenge.upsert({ where: { id: challenge.id }, create: challenge, update: challenge });
		}

		await this.seedRotatedSessions(now);
		const unusedBackupCode: string = requireRow(codes.at(USED_BACKUP_CODE_COUNT), "first unused backup code");
		return { totpSecret, unusedBackupCode };
	}

	/**
	 * The MFA user's device sessions: one in the mobile app rotated three times
	 * (previous token hash kept for the grace window), one in the merchant app,
	 * and a revoked session for every revocation path — the user (sign-out /
	 * revoke from the device list), an admin's RBAC change, and every system
	 * marker — each with its `deletedBy` (docs/technical/mobile/mobile-app.md §8.3).
	 */
	private async seedRotatedSessions(now: number): Promise<void> {
		const { mfaUser, superAdmin } = this.cast;
		const revocations: readonly { readonly key: string; readonly by: SessionRevoker; readonly profile: SeedDeviceProfile }[] = [
			{ key: "refresh-revoked", by: revokedByUser(mfaUser.id), profile: SEED_DEVICE_PROFILES.webFirefoxLinux },
			{ key: "refresh-revoked-admin", by: revokedByUser(superAdmin.id), profile: SEED_DEVICE_PROFILES.adminEdgeWindows },
			{ key: "refresh-revoked-reuse", by: revokedBySystem("system:rotation-reuse"), profile: SEED_DEVICE_PROFILES.mobilePixel },
			{ key: "refresh-revoked-logout-all", by: revokedBySystem("system:logout-all"), profile: SEED_DEVICE_PROFILES.webSafariIphone },
			{ key: "refresh-revoked-expired", by: revokedBySystem("system:expired-cleanup"), profile: SEED_DEVICE_PROFILES.webChromeMac },
			{ key: "refresh-revoked-limit", by: revokedBySystem("system:session-limit"), profile: SEED_DEVICE_PROFILES.merchantChromeTablet },
			{ key: "refresh-revoked-rbac", by: revokedBySystem("system:rbac-mutation"), profile: SEED_DEVICE_PROFILES.merchantSafariMac },
		];
		const sessions: SeedSession[] = [
			{
				id: this.id("refresh-rotated"),
				userId: mfaUser.id,
				tokenHash: await this.crypto.hash(this.material("refresh:current").toString("hex")),
				previousTokenHash: await this.crypto.hash(this.material("refresh:previous").toString("hex")),
				rotationVersion: 3,
				profile: SEED_DEVICE_PROFILES.mobileIphone,
				signInMethod: "PASSWORD_TOTP_NEW_DEVICE_CODE",
				ipAddress: USER_IP,
				lastIpAddress: SECOND_USER_IP,
				location: { country: "MY", region: "Selangor", city: "Petaling Jaya" },
				createdAt: now - 3 * DAY_MS,
				lastActiveAt: now - 2 * HOUR_MS,
				expiresAt: now + 7 * DAY_MS,
			},
			{
				id: this.id("refresh-merchant"),
				userId: mfaUser.id,
				tokenHash: await this.crypto.hash(this.material("refresh:merchant").toString("hex")),
				profile: SEED_DEVICE_PROFILES.merchantSafariMac,
				signInMethod: "PASSWORD_BACKUP_CODE",
				ipAddress: USER_IP,
				lastIpAddress: USER_IP,
				location: null,
				createdAt: now - DAY_MS,
				lastActiveAt: now - 20 * MINUTE_MS,
				expiresAt: now + 6 * DAY_MS,
			},
		];
		for (const [index, revocation] of revocations.entries()) {
			const signedInAt: number = now - (index + 2) * DAY_MS;
			const revokedAt: number = revocation.by.kind === "system" && revocation.by.marker === "system:expired-cleanup" ? now - HOUR_MS : signedInAt + DAY_MS;
			sessions.push({
				id: this.id(revocation.key),
				userId: mfaUser.id,
				tokenHash: await this.crypto.hash(this.material(`refresh:${revocation.key}`).toString("hex")),
				profile: revocation.profile,
				signInMethod: "PASSWORD_TOTP",
				ipAddress: USER_IP,
				lastIpAddress: SECOND_USER_IP,
				location: { country: "MY", region: "Kuala Lumpur", city: "Kuala Lumpur" },
				createdAt: signedInAt,
				lastActiveAt: revokedAt - HOUR_MS,
				// The expired-cleanup session was retired after its expiry; the others were still live when revoked.
				expiresAt: revocation.by.kind === "system" && revocation.by.marker === "system:expired-cleanup" ? now - 2 * HOUR_MS : signedInAt + 7 * DAY_MS,
				revoked: { at: revokedAt, by: revocation.by },
			});
		}
		for (const session of sessions) {
			const row: Prisma.RefreshTokenUncheckedCreateInput = seedSessionRow(session);
			await prisma.refreshToken.upsert({ where: { id: requireRow(session.id, "seeded session id") }, create: row, update: row });
		}
		// Each revocation that ends every session in the app (an admin's RBAC change, refresh-token reuse,
		// "sign out everywhere", an RBAC job) bumps `tokenVersion`, and the `users_authorization_change_stamp`
		// trigger stamps `authorizationChangedAt` from the database clock — the cache-invalidation backstop's
		// input, never written by application code. An absolute value keeps a re-seed from bumping it again.
		const tokenVersion: number = revocations.filter((revocation): boolean => TOKEN_VERSION_BUMPING_REVOCATIONS.has(revocation.key)).length;
		await prisma.user.update({ where: { id: mfaUser.id }, data: { tokenVersion } });
	}

	/**
	 * The MFA user's passkeys (ADR 080): a synced one (Google Password Manager, used two hours ago), a security key
	 * that counts its signatures (never used yet) and a removed one (soft-deleted by its owner); plus a WebAuthn
	 * challenge of each purpose: a consumed registration, a live second step of the live login challenge, and an
	 * expired passwordless one. The keys are random bytes: no seeded passkey can sign in (no device holds them).
	 */
	private async seedPasskeys(now: number): Promise<number> {
		const { mfaUser } = this.cast;
		const key = (name: string): string => this.material(`passkey:${name}`).toString("base64url");
		const credentials: WithId<Prisma.WebAuthnCredentialUncheckedCreateInput>[] = [
			{
				id: this.id("passkey-synced"),
				userId: mfaUser.id,
				credentialId: key("synced:id"),
				publicKey: key("synced:public-key"),
				counter: 0,
				transports: ["hybrid", "internal"],
				deviceType: "MULTI_DEVICE",
				backedUp: true,
				aaguid: GOOGLE_PASSWORD_MANAGER_AAGUID,
				name: "Pixel 9",
				lastUsedAt: now - 2 * HOUR_MS,
				createdAt: now - 10 * DAY_MS,
			},
			{
				id: this.id("passkey-security-key"),
				userId: mfaUser.id,
				credentialId: key("security-key:id"),
				publicKey: key("security-key:public-key"),
				counter: SECURITY_KEY_SIGNATURE_COUNT,
				transports: ["usb", "nfc"],
				deviceType: "SINGLE_DEVICE",
				backedUp: false,
				aaguid: YUBIKEY_5_AAGUID,
				name: "YubiKey 5C",
				lastUsedAt: null,
				createdAt: now - 3 * DAY_MS,
			},
			{
				id: this.id("passkey-removed"),
				userId: mfaUser.id,
				credentialId: key("removed:id"),
				publicKey: key("removed:public-key"),
				counter: 0,
				transports: ["internal"],
				deviceType: "MULTI_DEVICE",
				backedUp: true,
				aaguid: ICLOUD_KEYCHAIN_AAGUID,
				name: "Old iPhone",
				lastUsedAt: now - 20 * DAY_MS,
				createdAt: now - 60 * DAY_MS,
				isDeleted: true,
				deletedAt: now - DAY_MS,
				deletedBy: mfaUser.id,
			},
		];
		for (const credential of credentials) {
			await prisma.webAuthnCredential.upsert({ where: { id: credential.id }, create: credential, update: credential });
		}
		const digest = (name: string): string =>
			createHash("sha256")
				.update(this.material(`passkey-challenge:${name}`))
				.digest("hex");
		const challenges: WithId<Prisma.WebAuthnChallengeUncheckedCreateInput>[] = [
			{
				id: this.id("passkey-challenge-registration"),
				userId: mfaUser.id,
				purpose: "REGISTRATION",
				challengeHash: digest("registration"),
				loginChallengeId: null,
				expiresAt: now - 3 * DAY_MS + WEB_AUTHN_CHALLENGE_TTL_MS,
				consumedAt: now - 3 * DAY_MS + MINUTE_MS,
				createdAt: now - 3 * DAY_MS,
			},
			{
				id: this.id("passkey-challenge-second-factor"),
				userId: mfaUser.id,
				purpose: "SECOND_FACTOR",
				challengeHash: digest("second-factor"),
				loginChallengeId: this.id("login-challenge-live"),
				expiresAt: now + WEB_AUTHN_CHALLENGE_TTL_MS,
				consumedAt: null,
				createdAt: now,
			},
			{
				id: this.id("passkey-challenge-passwordless"),
				userId: null,
				purpose: "PASSWORDLESS",
				challengeHash: digest("passwordless"),
				loginChallengeId: null,
				expiresAt: now - HOUR_MS + WEB_AUTHN_CHALLENGE_TTL_MS,
				consumedAt: null,
				createdAt: now - HOUR_MS,
			},
		];
		for (const challenge of challenges) {
			await prisma.webAuthnChallenge.upsert({ where: { id: challenge.id }, create: challenge, update: challenge });
		}
		return credentials.length;
	}

	/** A user who scanned the QR code but has not confirmed the first TOTP yet. */
	private async seedEnrollingUser(now: number): Promise<void> {
		const { enrollingUser } = this.cast;
		const existing = await prisma.twoFactorPendingSetup.findUnique({ where: { userId: enrollingUser.id }, select: { id: true } });
		if (existing === null) {
			const encrypted = this.secrets.encrypt(this.totpSecret(enrollingUser), "totp-pending");
			const hashes: string[] = await Promise.all(this.backupCodes(enrollingUser).map((code: string) => this.crypto.hash(code)));
			await prisma.twoFactorPendingSetup.create({
				data: {
					id: this.id("pending-setup"),
					userId: enrollingUser.id,
					secretCiphertext: encrypted.ciphertext,
					secretIv: encrypted.iv,
					secretKeyVersion: encrypted.keyVersion,
					backupCodesHashes: hashes,
					expiresAt: now + PENDING_SETUP_TTL_MS,
					createdAt: now,
				},
			});
		} else {
			await prisma.twoFactorPendingSetup.update({ where: { userId: enrollingUser.id }, data: { expiresAt: now + PENDING_SETUP_TTL_MS } });
		}
		await prisma.user.update({ where: { id: enrollingUser.id }, data: { lastLoginAt: now - 5 * MINUTE_MS } });
	}

	/** Five wrong passwords in a row: locked for the lockout window. */
	private async seedLockedUser(now: number): Promise<void> {
		await prisma.user.update({
			where: { id: this.cast.lockedUser.id },
			data: { failedLoginAttempts: MAX_FAILED_LOGIN_ATTEMPTS, lockedUntil: now + LOCK_DURATION_MS, lastLoginAt: now - 6 * DAY_MS },
		});
	}

	/** Two earlier passwords per cast user, then the current one — as change/reset write them. */
	private async seedPasswordHistory(): Promise<number> {
		const users: User[] = [this.cast.mfaUser, this.cast.lockedUser, this.cast.recoveredUser];
		let rows = 0;
		for (const user of users) {
			const entries: { readonly key: string; readonly createdAt: number; readonly hash: () => Promise<string> }[] = [
				{ key: "oldest", createdAt: daysAgo(400), hash: async () => this.crypto.hash(this.material(`password:${user.id}:oldest`).toString("base64")) },
				{ key: "previous", createdAt: daysAgo(180), hash: async () => this.crypto.hash(this.material(`password:${user.id}:previous`).toString("base64")) },
				{ key: "current", createdAt: daysAgo(30), hash: async () => Promise.resolve(user.passwordHash) },
			];
			for (const entry of entries) {
				const id = this.id(`password-history:${user.id}:${entry.key}`);
				if ((await prisma.passwordHistory.findUnique({ where: { id }, select: { id: true } })) === null) {
					await prisma.passwordHistory.create({ data: { id, userId: user.id, passwordHash: await entry.hash(), createdAt: entry.createdAt } });
				}
				rows += 1;
			}
		}
		return rows;
	}

	/** One grant per lifecycle state, each transition with its tenant audit row (real actor + active policy version). */
	private async seedSupportAccess(now: number): Promise<number> {
		const { superAdmin, supportAccess } = this.cast;
		const grants: {
			readonly key: string;
			readonly status: SupportAccessGrantStatus;
			readonly requestedAt: number;
			readonly approved: boolean;
			readonly revokedAt: number | null;
			readonly mode: "READ_ONLY" | "WRITE_ELEVATED";
		}[] = [
			{ key: "active", status: "ACTIVE", requestedAt: now - 30 * MINUTE_MS, approved: true, revokedAt: null, mode: "READ_ONLY" },
			{ key: "pending", status: "PENDING_TENANT_APPROVAL", requestedAt: now - 5 * MINUTE_MS, approved: false, revokedAt: null, mode: "READ_ONLY" },
			{ key: "revoked", status: "REVOKED", requestedAt: now - 3 * DAY_MS, approved: true, revokedAt: now - 3 * DAY_MS + HOUR_MS, mode: "WRITE_ELEVATED" },
			{ key: "expired", status: "EXPIRED", requestedAt: now - 20 * DAY_MS, approved: true, revokedAt: null, mode: "READ_ONLY" },
		];
		for (const grant of grants) {
			const id = this.id(`support-grant:${grant.key}`);
			const data: Omit<Prisma.SupportAccessGrantUncheckedCreateInput, "id"> = {
				tenantId: supportAccess.tenantId,
				supportUserId: superAdmin.id,
				mode: grant.mode,
				status: grant.status,
				reason: `Customer ticket: investigating ${grant.key === "revoked" ? "a disputed refund" : "missing reward redemptions"}`,
				ticketRef: `SUP-${String(4500 + grants.indexOf(grant))}`,
				tenantApprovedById: grant.approved ? supportAccess.owner.id : null,
				expiresAt: grant.requestedAt + SUPPORT_GRANT_DURATION_MS,
				revokedAt: grant.revokedAt,
				createdAt: grant.requestedAt,
			};
			await prisma.supportAccessGrant.upsert({ where: { id }, create: { id, ...data }, update: data });

			const audits: WithId<Prisma.TenantAuditLogUncheckedCreateInput>[] = [this.supportAudit(id, "requested", superAdmin.id, grant.requestedAt, { mode: grant.mode })];
			if (grant.approved) {
				audits.push(this.supportAudit(id, "approved", supportAccess.owner.id, grant.requestedAt + 2 * MINUTE_MS, null));
			}
			if (grant.revokedAt !== null) {
				audits.push(this.supportAudit(id, "revoked", superAdmin.id, grant.revokedAt, null));
			}
			for (const audit of audits) {
				await prisma.tenantAuditLog.upsert({ where: { id: audit.id }, create: audit, update: audit });
			}
		}
		await this.seedSupportGrantRequest(this.id("support-grant:active"));
		await this.seedImpersonationUnderGrant(this.id("support-grant:revoked"), now - 3 * DAY_MS);
		return grants.length;
	}

	/**
	 * While the (later revoked) grant was approved, the SuperAdmin impersonated the tenant's owner:
	 * a tenant member, so the session records the grant that authorized it (D21).
	 */
	private async seedImpersonationUnderGrant(grantId: string, grantRequestedAt: number): Promise<void> {
		const { superAdmin, supportAccess } = this.cast;
		const sessionId = this.id("impersonation-session-support-grant");
		const startedAt = grantRequestedAt + 5 * MINUTE_MS;
		const endedAt = startedAt + IMPERSONATION_DURATION_MS;
		const session: Omit<Prisma.ImpersonationSessionUncheckedCreateInput, "id"> = {
			impersonatorId: superAdmin.id,
			targetUserId: supportAccess.owner.id,
			startedAt,
			expiresAt: startedAt + IMPERSONATION_TTL_MS,
			endedAt,
			endedBy: superAdmin.id,
			endReason: "STOPPED",
			ipAddress: SUPPORT_IP,
			userAgent: SUPPORT_USER_AGENT,
			supportAccessGrantIds: [grantId],
			createdAt: startedAt,
			updatedAt: endedAt,
		};
		await prisma.impersonationSession.upsert({ where: { id: sessionId }, create: { id: sessionId, ...session }, update: session });
		for (const [key, action, at] of [
			["impersonation-audit-support-start", ImpersonationAuditAction.START, startedAt],
			["impersonation-audit-support-stop", ImpersonationAuditAction.STOP, endedAt],
		] satisfies [string, string, number][]) {
			const row: WithId<Prisma.ImpersonationAuditLogUncheckedCreateInput> = {
				id: this.id(key),
				impersonatorId: superAdmin.id,
				targetUserId: supportAccess.owner.id,
				sessionId,
				action,
				ipAddress: SUPPORT_IP,
				userAgent: SUPPORT_USER_AGENT,
				createdAt: at,
			};
			// Append-only (UPDATE is withheld from app_runtime): a re-run keeps the row as first written.
			await prisma.impersonationAuditLog.upsert({ where: { id: row.id }, create: row, update: {} });
		}
	}

	/** The request audit row of the SuperAdmin reading the tenant under the active grant: the grant id is on the row. */
	private async seedSupportGrantRequest(grantId: string): Promise<void> {
		const { superAdmin, supportAccess } = this.cast;
		const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: supportAccess.tenantId }, select: { slug: true } });
		const endpoint = `${API_VERSION_PREFIX}/tenants/:tenantSlug/context`;
		const { id, row } = entry(SUPPORT_GRANT_TENANT_READ_REQUEST, {
			method: "GET",
			endpoint,
			path: endpoint.replace(":tenantSlug", tenant.slug),
			outcome: "SUCCEEDED",
			responseStatus: 200,
			errorCode: null,
			actorUserId: superAdmin.id,
			impersonatorUserId: null,
			...NO_MACHINE_PRINCIPAL,
			tenantId: supportAccess.tenantId,
			locationId: null,
			requestParams: toAuditPayload({ params: { tenantSlug: tenant.slug }, query: {} }),
			requestBody: null,
			responseBody: toAuditPayload({ success: true, data: { tenantId: supportAccess.tenantId } }),
			systemOperations: ["auth.membership.lookup"],
			supportAccessGrantId: grantId,
		});
		await prisma.auditLog.upsert({ where: { id }, create: { id, ...toAuditLogCreateInput(row) }, update: {} });
	}

	private supportAudit(
		grantId: string,
		transition: "requested" | "approved" | "revoked",
		actorUserId: string,
		at: number,
		metadata: Prisma.InputJsonObject | null,
	): WithId<Prisma.TenantAuditLogUncheckedCreateInput> {
		const id = this.id(`support-audit:${grantId}:${transition}`);
		return {
			id,
			tenantId: this.cast.supportAccess.tenantId,
			actorUserId,
			action: `support.grant_${transition}`,
			resourceType: "SupportAccessGrant",
			resourceId: grantId,
			decision: transition === "approved" ? "Allow" : null,
			correlationId: id.replaceAll("-", "").slice(0, 21),
			...(metadata === null ? {} : { metadata }),
			createdAt: at,
		};
	}
}

/** The cast by e-mail, as a scenario declares it (resolved against the seeded users). */
export interface AccountSecurityCastEmails {
	readonly namespace: string;
	readonly superAdmin: string;
	readonly recoveredUser: string;
	readonly mfaUser: string;
	readonly enrollingUser: string;
	readonly lockedUser: string;
	readonly supportAccess: { readonly tenantId: string; readonly ownerEmail: string };
}

/** Resolves the cast's users, seeds everything and logs the developer credentials. */
export async function seedAccountSecurity(emails: AccountSecurityCastEmails, log: (line: string) => void): Promise<AccountSecuritySeedSummary> {
	const user = async (email: string): Promise<User> => prisma.user.findUniqueOrThrow({ where: { email, isDeleted: false } });
	const summary = await new AccountSecuritySeeder({
		namespace: emails.namespace,
		superAdmin: await user(emails.superAdmin),
		recoveredUser: await user(emails.recoveredUser),
		mfaUser: await user(emails.mfaUser),
		enrollingUser: await user(emails.enrollingUser),
		lockedUser: await user(emails.lockedUser),
		supportAccess: { tenantId: emails.supportAccess.tenantId, owner: await user(emails.supportAccess.ownerEmail) },
	}).seed();
	log(
		`✅ Account security: ${String(summary.impersonationSessions)} impersonation session, ${String(summary.mfaRecoveryRequests)} completed MFA recovery, ${String(summary.backupCodes)} backup codes, ${String(summary.loginChallenges)} login challenges, ${String(summary.passkeys)} passkeys, ${String(summary.pendingSetups)} pending 2FA setup, ${String(summary.passwordHistoryRows)} password-history rows, ${String(summary.supportAccessGrants)} support-access grants`,
	);
	log(`   MFA demo user ${emails.mfaUser}: TOTP secret ${summary.mfaUserTotpSecret} · unused backup code ${summary.mfaUserUnusedBackupCode}`);
	log(`   Locked demo user ${emails.lockedUser} (15 min) · mid-enrollment demo user ${emails.enrollingUser}`);
	return summary;
}
