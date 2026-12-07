import { epochMs, type AuthFlowEvent, type EmailSendResult, type JsonValue, type PlatformEventInput } from "@workspace/shared";
import Redis from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { NodeOperatorIdentityProvider } from "../../../../../platform/infrastructure/operator-identity";
import type { TelemetryRecordResult } from "../../../../../platform/infrastructure/outbox/platform-outbox.service";
import { expiryToMilliseconds as parseExpiryToMilliseconds } from "@kit/auth-session";
import { DEFAULT_MAGIC_LINK_TTL_MS } from "@kit/magic-link";
import { AuthFlowTrackingError } from "../../../../../platform/presentation/http/security/decorators/track-auth-flow.decorator";
import type { UserInvalidationScope } from "../../../../authorization/public-api";
import type { BaseEmailProps, BaseEmailTemplate, EmailRequestTransactionalPort } from "../../../../notifications/public-api";
import type { LoginVerificationRecord } from "../../../application/ports/login-verification-store.port";
import { AccessTokenInvalidationAdapter } from "../access-token-invalidation.adapter";
import { OutboxAuthFlowRecorder, TrackedAuthFlowSubject } from "../auth-flow.adapters";
import { IdentityEmailAdapter } from "../identity-email.adapter";
import { emailDomainOf, identityFlagFacts } from "../identity-flag-facts";
import { identitySettingsFrom, magicLinkIssuerFrom } from "../identity-settings.provider";
import { LoginVerificationStore } from "../login-verification.store";
import { NodeOperatorIdentity } from "../operator-identity.adapter";
import { OutboxIdentityTelemetry } from "../outbox-identity-telemetry";
import { PrismaImpersonationTenantFacts } from "../prisma-impersonation-tenant-facts";
import { TransactionalRequestAudit } from "../request-audit.adapter";
import { UuidIdGenerator } from "../uuid-id-generator";

const NOW = epochMs(1_800_000_000_000);
const USER = "11111111-1111-4111-8111-111111111111";
const TTL_MS = 60_000;
const RECORD: LoginVerificationRecord = { userId: USER, codeHash: "hash", clientType: "web", deviceInfo: "Firefox", ipAddress: "198.51.100.7", signInMethod: "PASSWORD" };
const SENT: EmailSendResult = { ok: true, id: "email-1", mode: "queued" };

/** A telemetry outbox that records what it was asked to write. */
class RecordingTelemetryOutbox {
	public readonly recorded: PlatformEventInput[] = [];

	public recordTelemetry(input: PlatformEventInput): Promise<TelemetryRecordResult> {
		this.recorded.push(input);
		return Promise.resolve({ recorded: false, error: "not stored in a unit test" });
	}
}

describe("identity's outbox telemetry", () => {
	it("records an auth flow outcome as an auth.flow event", async () => {
		const outbox = new RecordingTelemetryOutbox();
		const event: AuthFlowEvent = { flow: "login", userId: USER, clientType: "web", status: "succeeded", error: null, durationMs: 12 };

		await expect(new OutboxAuthFlowRecorder(outbox).recordFlow(event)).resolves.toEqual({ recorded: false, error: "not stored in a unit test" });

		expect(outbox.recorded).toEqual([{ type: "auth.flow", payload: event }]);
	});

	it("records a session action as succeeded or failed, with a whole, non-negative duration", async () => {
		const outbox = new RecordingTelemetryOutbox();
		const telemetry = new OutboxIdentityTelemetry(outbox);

		await telemetry.recordSessionAction({ action: "refresh", userId: USER, error: null, durationMs: 4.6 });
		await telemetry.recordSessionAction({ action: "logout-all", userId: USER, error: "INVALID_TOKEN", durationMs: -3 });

		expect(outbox.recorded).toEqual([
			{ type: "session.action", payload: { action: "refresh", userId: USER, status: "succeeded", error: null, durationMs: 5 } },
			{ type: "session.action", payload: { action: "logout-all", userId: USER, status: "failed", error: "INVALID_TOKEN", durationMs: 0 } },
		]);
	});

	it("names the flow's subject, which only a tracked flow may do", () => {
		expect(() => {
			new TrackedAuthFlowSubject().identify(USER);
		}).toThrow(AuthFlowTrackingError);
	});
});

describe("AccessTokenInvalidationAdapter", () => {
	it("broadcasts the access-token drop under the closest authorization trigger", async () => {
		const scopes: UserInvalidationScope[] = [];
		const adapter = new AccessTokenInvalidationAdapter({
			invalidateUsers: (userIds: readonly string[], scope: UserInvalidationScope): Promise<void> => {
				scopes.push(scope);
				return Promise.resolve();
			},
		});

		await adapter.invalidateUsers([USER], "two_factor_enabled");
		await adapter.invalidateUsers([USER], "account_banned");

		expect(scopes).toEqual([
			{ accessTokenState: true, trigger: "password_changed" },
			{ accessTokenState: true, trigger: "logout_all_devices" },
		]);
	});
});

describe("identity's small adapters", () => {
	it("generates row ids and names the operator", () => {
		expect(new UuidIdGenerator().next()).not.toBe(new UuidIdGenerator().next());
		expect(new NodeOperatorIdentity().current()).toEqual(new NodeOperatorIdentityProvider().current());
	});

	it("reads the identity settings from the validated config", () => {
		const config = createTestTypedConfig();

		expect(identitySettingsFrom(config)).toEqual({
			mfaEnrollmentGraceMs: config.mfa.enrollmentDeadlineMs,
			mfaRecoveryDelayMs: config.mfa.recoveryDelayMs,
			mfaStepUpTtlMs: config.mfa.stepUpTtlMs,
			loginVerificationMode: config.auth.loginVerificationMode,
			sessionLifetimeMs: parseExpiryToMilliseconds(config.auth.jwtRefreshExpiry),
			twoFactorIssuer: config.auth.twoFactorIssuer,
		});
	});

	it("builds the magic-link issuer with the kit's 15-minute links and the configured bcrypt cost", async () => {
		const issuer = magicLinkIssuerFrom(createTestTypedConfig());
		const secrets = await issuer.secrets();

		expect(issuer.ttlMs).toBe(DEFAULT_MAGIC_LINK_TTL_MS);
		await expect(issuer.codeMatches(issuer.linkFor(secrets, { id: "ml-1", userId: "u-1" }, NOW), secrets.code)).resolves.toBe(true);
	});

	it("writes the request's audit row on the unit-of-work transaction", async () => {
		const prisma = new RecordingPrisma();
		const bodies: JsonValue[] = [];
		const audit = new TransactionalRequestAudit(
			{
				recordInTransaction: (_db, body: JsonValue): Promise<void> => {
					bodies.push(body);
					return Promise.resolve();
				},
			},
			prisma.client,
		);

		await audit.recordSuccess({ ok: true });

		expect(bodies).toEqual([{ ok: true }]);
	});

	it("reads a person's email domain for feature flags, lower-cased, and none for a missing person", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("user.findFirst", { email: "ann@ACME.test" }, null);
		const { emailDomain } = identityFlagFacts(prisma.transactions());
		if (emailDomain === undefined) {
			throw new Error("identity supplies the email-domain fact");
		}

		await expect(emailDomain(USER)).resolves.toBe("acme.test");
		await expect(emailDomain(USER)).resolves.toBeNull();
		expect(emailDomainOf("no-domain")).toBeNull();
	});

	it("lists an impersonation target's tenants and the impersonator's approved grants", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("membership.findMany", [{ tenantId: "t-1" }]).answer("supportAccessGrant.findMany", [{ id: "g-1", tenantId: "t-1" }]);
		const facts = new PrismaImpersonationTenantFacts(prisma.transactions());

		await expect(facts.membershipTenantIds(USER)).resolves.toEqual(["t-1"]);
		await expect(facts.approvedGrants(USER, NOW)).resolves.toEqual([{ grantId: "g-1", tenantId: "t-1" }]);
		expect(prisma.argsOf("supportAccessGrant.findMany")).toMatchObject([{ where: { supportUserId: USER, expiresAt: { gt: BigInt(NOW) } } }]);
	});
});

describe("IdentityEmailAdapter", () => {
	it("requests each email on the transaction, binding the request port on the first email only", async () => {
		const sent: string[] = [];
		let bound = 0;
		const requests: EmailRequestTransactionalPort = {
			request: <TProps extends BaseEmailProps>(template: BaseEmailTemplate<TProps>): Promise<EmailSendResult> => {
				sent.push(template.constructor.name);
				return Promise.resolve(SENT);
			},
		};
		const emails = new IdentityEmailAdapter((): EmailRequestTransactionalPort => {
			bound += 1;
			return requests;
		}, createTestTypedConfig());

		await emails.sendVerificationEmail("ann@acme.test", "token", "web");
		await emails.sendPasswordResetEmail("ann@acme.test", "token", undefined);
		await emails.sendMagicLinkEmail("ann@acme.test", { token: "ab".repeat(32), code: "048213", expiresInMinutes: 15 }, "admin");
		await emails.sendAccountLockedEmail("ann@acme.test", NOW);
		await emails.sendPasswordChangedEmail("ann@acme.test");
		await emails.sendTwoFactorEnabledEmail("ann@acme.test");
		await emails.sendTwoFactorDisabledEmail("ann@acme.test");
		await emails.sendPasskeyAddedEmail("ann@acme.test", "Key");
		await emails.sendPasskeyRemovedEmail("ann@acme.test", "Key");
		await expect(emails.sendLoginVerificationEmail("ann@acme.test", "123456", "Firefox", "198.51.100.7")).resolves.toEqual(SENT);
		await emails.sendMfaRecoveryUserNotification("ann@acme.test", "Title", "Message");
		await emails.sendMfaRecoveryAdminNotification("admin@acme.test", "Title", "Message");

		expect(bound).toBe(1);
		expect(sent).toEqual([
			"VerificationEmailTemplate",
			"PasswordResetEmailTemplate",
			"MagicLinkEmailTemplate",
			"AccountLockedEmailTemplate",
			"PasswordChangedEmailTemplate",
			"TwoFactorEnabledEmailTemplate",
			"TwoFactorDisabledEmailTemplate",
			"PasskeyAddedEmailTemplate",
			"PasskeyRemovedEmailTemplate",
			"LoginVerificationEmailTemplate",
			"AdminAlertEmailTemplate",
			"AdminAlertEmailTemplate",
		]);
	});
});

describe("LoginVerificationStore", () => {
	async function exercise(store: LoginVerificationStore): Promise<void> {
		await expect(store.findChallenge("v-1")).resolves.toBeNull();
		await store.saveChallenge("v-1", RECORD, TTL_MS);
		await expect(store.findChallenge("v-1")).resolves.toEqual(RECORD);
		await expect(store.isDeviceRecognized(USER, "device")).resolves.toBe(false);
		await store.markDeviceRecognized(USER, "device", TTL_MS);
		await expect(store.isDeviceRecognized(USER, "device")).resolves.toBe(true);
		await expect(store.wasRecentlyVerified(USER)).resolves.toBe(false);
		await store.markRecentlyVerified(USER, NOW, TTL_MS);
		await expect(store.wasRecentlyVerified(USER)).resolves.toBe(true);
		await store.deleteChallenge("v-1");
	}

	it("keeps the state in memory when Redis is absent, counting attempts synchronously", async () => {
		const store = new LoginVerificationStore(createTestTypedConfig(), null);

		await exercise(store);
		await expect(store.findChallenge("v-1")).resolves.toBeNull();
		await expect(store.incrementAttempts("v-1", TTL_MS)).resolves.toBe(1);
		await expect(store.incrementAttempts("v-1", TTL_MS)).resolves.toBe(2);
	});

	describe("with a ready Redis", () => {
		let redis: Redis;
		const values = new Map<string, string>();

		beforeEach(() => {
			values.clear();
			redis = new Redis({ lazyConnect: true });
			redis.status = "ready";
			vi.spyOn(redis, "get").mockImplementation((key: string | Buffer) => Promise.resolve(values.get(String(key)) ?? null));
			vi.spyOn(redis, "set").mockImplementation((key: string | Buffer, value: string | Buffer | number) => {
				values.set(String(key), String(value));
				return Promise.resolve("OK");
			});
		});

		afterEach(() => {
			redis.disconnect();
		});

		it("keeps the state in Redis, deleting a challenge and its attempt counter", async () => {
			const deleted = vi.spyOn(redis, "del").mockResolvedValue(1);
			const namespace = createTestTypedConfig().redisNamespace;

			await exercise(new LoginVerificationStore(createTestTypedConfig(), redis));

			expect(deleted.mock.calls).toEqual([[namespace.key("login_verify:v-1")], [namespace.key("login_verify_attempts:v-1")]]);
		});

		it("counts attempts with INCR and PEXPIRE in one MULTI", async () => {
			const pipeline = redis.multi();
			vi.spyOn(pipeline, "exec").mockResolvedValue([
				[null, 3],
				[null, 1],
			]);
			vi.spyOn(redis, "multi").mockReturnValue(pipeline);

			await expect(new LoginVerificationStore(createTestTypedConfig(), redis).incrementAttempts("v-1", TTL_MS)).resolves.toBe(3);
		});

		it("reports a stored challenge it cannot read as corrupt", async () => {
			const store = new LoginVerificationStore(createTestTypedConfig(), redis);
			const key = createTestTypedConfig().redisNamespace.key("login_verify:v-1");

			values.set(key, "{not json");
			await expect(store.findChallenge("v-1")).resolves.toBe("corrupt");
			values.set(key, JSON.stringify({ userId: USER }));
			await expect(store.findChallenge("v-1")).resolves.toBe("corrupt");
		});
	});
});
