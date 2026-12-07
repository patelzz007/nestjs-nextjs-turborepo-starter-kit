// config/api-config/api-config.grouping.ts — The flat environment grouped into `ApiConfig`.
// Part of the API environment contract; `../api-config.schema.ts` is its public entry.

import { DeploymentEnvironmentSchema, type NodeEnv, NodeEnvSchema, TenantIdSchema } from "@workspace/shared";
import { toKafkaSecurityOptions } from "@kit/messaging/kafka";

import { resolveApiPublicUrl } from "../api-public-url";
import type { StorageProviderSetting } from "../api-env.fields";
import {
	DEFAULT_MOBILE_SCHEME,
	EXPO_GO_SCHEME,
	DEFAULT_SMS_ALLOWED_COUNTRIES,
	DEFAULT_STORAGE_DOWNLOAD_TTL_SECONDS,
	hostTimeZone,
	LOCAL_PRIVATE_CONTAINER,
	LOCAL_PUBLIC_CONTAINER,
	NON_PRODUCTION_STORAGE_PHYSICAL_DELETE_DELAY_MS,
	NON_PRODUCTION_TENANT_KMS_PROVIDER,
	PRODUCTION_STORAGE_PHYSICAL_DELETE_DELAY_MS,
} from "./api-config.defaults";
import {
	androidApkKeyHashOrigin,
	configuredPrivateContainer,
	configuredPublicContainer,
	githubRepositoriesOf,
	resolveWebAuthnRpId,
	resolveApiDocsPolicy,
	resolveLogLevel,
	resolveMalwareScannerConfig,
	resolveObserveConfig,
	resolveRedisNamespace,
	resolveStorageProvider,
} from "./api-config.derivations";
import type { SocialSignInClientOptions } from "@kit/social-sign-in";

import type { ApiConfig, PaymentsConfig, TenancyConfig } from "./api-config.types";
import type { ApiEnv } from "./api-env.input";

// ── Grouping ───────────────────────────────────────────────────────────────

/** Single mode with its tenant id (guaranteed by `checkApiEnvRules`), or multi mode with no fallback id. */
export function resolveTenancy(env: Pick<ApiEnv, "TENANCY_ENABLED" | "DEFAULT_TENANT_ID">): TenancyConfig {
	if (env.TENANCY_ENABLED) {
		return { mode: "multi" };
	}
	if (env.DEFAULT_TENANT_ID === undefined) {
		throw new Error("DEFAULT_TENANT_ID is required in single-tenant mode (checkApiEnvRules enforces this)");
	}
	return { mode: "single", defaultTenantId: TenantIdSchema.parse(env.DEFAULT_TENANT_ID) };
}

/** Groups the validated flat environment into the typed `ApiConfig`. */
export function toApiConfig(env: ApiEnv): ApiConfig {
	const nodeEnv: NodeEnv = env.NODE_ENV;
	const isProduction: boolean = nodeEnv === NodeEnvSchema.enum.production;
	const provider: StorageProviderSetting = resolveStorageProvider(env);

	return {
		runtime: {
			nodeEnv,
			isProduction,
			isDevelopment: nodeEnv === NodeEnvSchema.enum.development,
			isTest: nodeEnv === NodeEnvSchema.enum.test,
			appName: env.APP_NAME,
			deploymentEnvironment: env.DEPLOYMENT_ENVIRONMENT ?? DeploymentEnvironmentSchema.enum.development,
		},
		http: {
			host: env.HOST,
			port: env.PORT,
			// Never the listen wildcard (0.0.0.0 is unreachable for a client): see api-public-url.ts.
			publicUrl: resolveApiPublicUrl({ configuredUrl: env.API_PUBLIC_URL, host: env.HOST, port: env.PORT, isDevelopment: nodeEnv === NodeEnvSchema.enum.development }),
			trustedProxies: env.TRUST_PROXY,
			corsOrigins: env.CORS_ORIGINS,
			cookieDomain: env.COOKIE_DOMAIN,
			securityHardeningEnabled: env.SECURITY_HARDENING_ENABLED ?? isProduction,
			apiDocs: resolveApiDocsPolicy(env.SWAGGER_ENABLED, isProduction),
			shutdownTimeoutMs: env.SHUTDOWN_TIMEOUT_MS,
		},
		clientApps: { webUrl: env.APP_URL, adminUrl: env.ADMIN_APP_URL, merchantUrl: env.MERCHANT_APP_URL },
		database: {
			url: env.DATABASE_URL,
			sessionUrl: env.DATABASE_SESSION_URL ?? env.DATABASE_URL,
			poolMax: env.DB_POOL_MAX,
			idleTimeoutMs: env.DB_IDLE_TIMEOUT_MS,
			allowExitOnIdle: !isProduction,
		},
		auth: {
			jwtAccessSecret: env.JWT_ACCESS_SECRET,
			jwtAccessExpiry: env.JWT_ACCESS_EXPIRY,
			jwtRefreshSecret: env.JWT_REFRESH_SECRET,
			jwtRefreshExpiry: env.JWT_REFRESH_EXPIRY,
			emailVerificationSecret: env.EMAIL_VERIFICATION_SECRET,
			twoFactorPendingSecret: env.TWO_FACTOR_PENDING_SECRET,
			twoFactorIssuer: env.TWO_FACTOR_ISSUER ?? env.APP_NAME,
			loginVerificationMode: env.LOGIN_VERIFICATION_MODE,
			passwordBreachCheck: env.PASSWORD_BREACH_CHECK,
			bcryptSaltRounds: env.BCRYPT_SALT_ROUNDS,
		},
		passkeys: {
			rpId: resolveWebAuthnRpId(env),
			rpName: env.TWO_FACTOR_ISSUER ?? env.APP_NAME,
			origins: [
				...new Set([env.APP_URL, env.ADMIN_APP_URL, env.MERCHANT_APP_URL].map((url: string): string => new URL(url).origin)),
				...(env.WEBAUTHN_ANDROID_CERT_FINGERPRINTS ?? []).map(androidApkKeyHashOrigin),
			],
			androidApp:
				env.WEBAUTHN_ANDROID_PACKAGE_NAME === undefined || env.WEBAUTHN_ANDROID_CERT_FINGERPRINTS === undefined
					? null
					: { packageName: env.WEBAUTHN_ANDROID_PACKAGE_NAME, certFingerprints: env.WEBAUTHN_ANDROID_CERT_FINGERPRINTS },
			appleAppIds: env.WEBAUTHN_APPLE_APP_IDS ?? [],
		},
		socialSignIn: {
			providers: socialProvidersOf(env),
			mobileReturnSchemes: env.SOCIAL_SIGN_IN_MOBILE_SCHEMES ?? (isProduction ? [DEFAULT_MOBILE_SCHEME] : [DEFAULT_MOBILE_SCHEME, EXPO_GO_SCHEME]),
		},
		mfa: {
			encryptionKeys: env.MFA_ENCRYPTION_KEYS,
			enrollmentDeadlineMs: env.MFA_ENROLLMENT_DEADLINE_MS,
			recoveryDelayMs: env.MFA_RECOVERY_DELAY_MS,
			stepUpTtlMs: env.MFA_STEP_UP_TTL_MS,
		},
		mobile: { minSupportedVersion: env.MOBILE_MIN_SUPPORTED_VERSION },
		sessions: { locationProvider: env.SESSION_LOCATION_PROVIDER, locationTimeoutMs: env.SESSION_LOCATION_TIMEOUT_MS },
		github: {
			token: env.GITHUB_TOKEN ?? null,
			repositories: githubRepositoriesOf(env.GITHUB_REPOSITORIES ?? []),
			requestTimeoutMs: env.GITHUB_REQUEST_TIMEOUT_MS,
			cacheTtlMs: env.GITHUB_CACHE_TTL_MS,
			credentialEncryptionKeys: env.GITHUB_CREDENTIAL_ENCRYPTION_KEYS ?? null,
			webhook: env.GITHUB_WEBHOOK_URL === undefined || env.GITHUB_WEBHOOK_SECRET === undefined ? null : { url: env.GITHUB_WEBHOOK_URL, secret: env.GITHUB_WEBHOOK_SECRET },
		},
		encryption: {
			tenantMasterKey: env.TENANT_ENCRYPTION_MASTER_KEY,
			tenantMasterKeyVersion: env.TENANT_ENCRYPTION_MASTER_KEY_VERSION,
			tenantPreviousMasterKeys: env.TENANT_ENCRYPTION_PREVIOUS_MASTER_KEYS ?? {},
			tenantKmsProvider: env.TENANT_KMS_PROVIDER ?? NON_PRODUCTION_TENANT_KMS_PROVIDER,
			tenantJobHmacSecret: env.TENANT_JOB_HMAC_SECRET ?? null,
			rewardCodeHashKeys: env.REWARD_CODE_HASH_KEYS,
		},
		email: {
			mode: env.EMAIL_MODE,
			provider: env.EMAIL_PROVIDER,
			resendApiKey: env.RESEND_API_KEY ?? null,
			mailpitUrl: env.MAILPIT_URL,
			fromAddress: env.EMAIL_FROM_ADDRESS,
			replyTo: env.EMAIL_REPLY_TO,
			// Mailpit already keeps every email, under its real recipient, on this machine: redirecting them
			// to one address there only hides whose email is whose (and breaks `pnpm mail:latest --to`).
			testTo: env.EMAIL_PROVIDER === "mailpit" ? undefined : env.EMAIL_TEST_TO,
			maxAttempts: env.EMAIL_MAX_ATTEMPTS,
			timeoutMs: env.EMAIL_TIMEOUT_MS,
			rateLimitPerMinute: env.EMAIL_RATE_LIMIT_PER_MINUTE,
			resendWebhookSecret: env.RESEND_WEBHOOK_SECRET ?? null,
			webhookRateLimitPerMinute: env.WEBHOOK_RATE_LIMIT_PER_MINUTE,
		},
		rateLimits: {
			throttleDefaultLimit: env.THROTTLE_DEFAULT_LIMIT,
			throttleStrictLimit: env.THROTTLE_STRICT_LIMIT,
			throttleTtlMs: env.THROTTLE_TTL_MS,
			securityCounterMaxKeys: env.SECURITY_COUNTER_MAX_KEYS,
			expectedInstances: env.RATE_LIMIT_EXPECTED_INSTANCES,
			exemptCidrs: env.RATE_LIMIT_EXEMPT_CIDRS ?? [],
			tenantTraffic: { ratePerSecond: env.RATE_LIMIT_TENANT_RATE_PER_SECOND, burst: env.RATE_LIMIT_TENANT_BURST },
			apiKeyTraffic: { ratePerSecond: env.RATE_LIMIT_API_KEY_RATE_PER_SECOND, burst: env.RATE_LIMIT_API_KEY_BURST },
		},
		caches: {
			authorizationTtlMs: env.AUTHORIZATION_CACHE_TTL_MS,
			authorizationMaxEntries: env.AUTHORIZATION_CACHE_MAX_ENTRIES,
			userSessionTtlMs: env.USER_SESSION_CACHE_TTL_MS,
			userSessionMaxEntries: env.USER_SESSION_CACHE_MAX_ENTRIES,
			accessTokenStateTtlMs: env.ACCESS_TOKEN_STATE_CACHE_TTL_MS,
			accessTokenStateMaxEntries: env.ACCESS_TOKEN_STATE_CACHE_MAX_ENTRIES,
			encryptionKeys: env.CACHE_ENCRYPTION_KEYS ?? null,
			memoryAlertPercent: env.CACHE_MEMORY_ALERT_PERCENT,
		},
		notifications: {
			pushProvider: env.PUSH_PROVIDER ?? (nodeEnv === NodeEnvSchema.enum.development || nodeEnv === NodeEnvSchema.enum.test ? "mailpit" : "none"),
			smsProvider: env.SMS_PROVIDER ?? (nodeEnv === NodeEnvSchema.enum.development || nodeEnv === NodeEnvSchema.enum.test ? "mailpit" : "none"),
			fcmServiceAccountJson: env.FCM_SERVICE_ACCOUNT_JSON ?? null,
			apns:
				env.APNS_KEY_ID === undefined || env.APNS_TEAM_ID === undefined || env.APNS_BUNDLE_ID === undefined || env.APNS_PRIVATE_KEY === undefined
					? null
					: { keyId: env.APNS_KEY_ID, teamId: env.APNS_TEAM_ID, bundleId: env.APNS_BUNDLE_ID, privateKey: env.APNS_PRIVATE_KEY, environment: env.APNS_ENVIRONMENT },
			twilio:
				env.TWILIO_ACCOUNT_SID === undefined || env.TWILIO_AUTH_TOKEN === undefined || env.TWILIO_MESSAGING_SERVICE_SID === undefined
					? null
					: { accountSid: env.TWILIO_ACCOUNT_SID, authToken: env.TWILIO_AUTH_TOKEN, messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID },
			smsAllowedCountries: env.SMS_ALLOWED_COUNTRIES ?? DEFAULT_SMS_ALLOWED_COUNTRIES,
			smsDailyLimitPerRecipient: env.SMS_DAILY_LIMIT_PER_RECIPIENT,
			smsDailyLimitPerTenant: env.SMS_DAILY_LIMIT_PER_TENANT,
			encryptionKeys: env.NOTIFICATIONS_ENCRYPTION_KEYS ?? null,
			broadcastBlockedLinkDomains: env.BROADCAST_BLOCKED_LINK_DOMAINS ?? [],
		},
		messaging: {
			redisUrl: env.REDIS_URL,
			kafkaBrokers: env.KAFKA_BROKERS,
			kafkaSecurity: toKafkaSecurityOptions(env),
			kafkaDeliveryTimeoutMs: env.KAFKA_DELIVERY_TIMEOUT_MS,
			rabbitmqUrl: env.RABBITMQ_URL,
			clientId: env.MESSAGING_CLIENT_ID,
			connectionName: env.MESSAGING_CONNECTION_NAME,
			bullPrefix: env.BULLMQ_PREFIX,
			redisNamespace: resolveRedisNamespace(env.REDIS_NAMESPACE, env.APP_NAME, nodeEnv),
		},
		storage: {
			provider,
			privateContainer: configuredPrivateContainer(env) ?? LOCAL_PRIVATE_CONTAINER,
			publicContainer: configuredPublicContainer(env) ?? LOCAL_PUBLIC_CONTAINER,
			firebaseProjectId: env.FIREBASE_PROJECT_ID ?? null,
			firebaseStorageBucket: env.FIREBASE_STORAGE_BUCKET ?? null,
			cloudfrontPublicDomain: env.STORAGE_CLOUDFRONT_PUBLIC_DOMAIN ?? null,
			cloudfrontDistributionId: env.STORAGE_CLOUDFRONT_DISTRIBUTION_ID ?? null,
			awsRegion: env.AWS_REGION,
			downloadTtlSeconds: env.STORAGE_DOWNLOAD_TTL_SECONDS ?? env.KYB_DOCUMENT_DOWNLOAD_TTL_SECONDS ?? DEFAULT_STORAGE_DOWNLOAD_TTL_SECONDS,
			physicalDeleteDelayMs:
				env.STORAGE_PHYSICAL_DELETE_DELAY_MS ?? (isProduction ? PRODUCTION_STORAGE_PHYSICAL_DELETE_DELAY_MS : NON_PRODUCTION_STORAGE_PHYSICAL_DELETE_DELAY_MS),
			processingCallbackSecret: env.STORAGE_PROCESSING_CALLBACK_SECRET ?? null,
			malwareScanner: resolveMalwareScannerConfig(env),
		},
		observability: {
			logLevel: resolveLogLevel(env.LOG_LEVEL, nodeEnv),
			memoryMonitoring: isProduction || env.MEMORY_MONITORING,
			memoryLeakDetection: {
				warmupMs: env.MEMORY_LEAK_WARMUP_MS,
				windowMs: env.MEMORY_LEAK_WINDOW_MS,
				growthThresholdMb: env.MEMORY_LEAK_GROWTH_THRESHOLD_MB,
			},
			// On everywhere but under tests, which must not leave files behind; TRANSACTION_LOG_ENABLED decides when set.
			transactionLog:
				(env.TRANSACTION_LOG_ENABLED ?? nodeEnv !== NodeEnvSchema.enum.test)
					? { directory: env.TRANSACTION_LOG_DIR, retentionDays: env.TRANSACTION_LOG_RETENTION_DAYS, timeZone: env.TRANSACTION_LOG_TIME_ZONE ?? hostTimeZone() }
					: null,
			observe: resolveObserveConfig(env),
		},
		tenancy: resolveTenancy(env),
		operations: {
			cloudTokens: { DIGITALOCEAN: env.DIGITALOCEAN_TOKEN ?? null, LINODE: env.LINODE_TOKEN ?? null, VULTR: env.VULTR_API_KEY ?? null, HETZNER: env.HCLOUD_TOKEN ?? null },
			backupDatabaseUrl: env.BACKUP_DATABASE_URL ?? null,
			restoreDrillDatabaseUrl: env.RESTORE_DRILL_DATABASE_URL ?? null,
			pgDumpDockerImage: env.BACKUP_PG_DUMP_DOCKER_IMAGE,
			executableSearchPath: env.PATH,
			loadTesting: { enabled: env.LOAD_TESTING_ENABLED, allowProduction: env.LOAD_TESTING_ALLOW_PRODUCTION, targetUrl: env.LOAD_TEST_TARGET_URL ?? null },
		},
		payments: resolvePaymentsConfig(env, isProduction),
		webhooks: { secretEncryptionKeys: env.WEBHOOK_SECRET_ENCRYPTION_KEYS ?? null, allowLoopbackUrls: env.WEBHOOK_ALLOW_LOOPBACK_URLS },
		inboundWebhooks: { retentionDays: env.INBOUND_WEBHOOK_RETENTION_DAYS },
		docsPublishing: {
			notionWebhookSecret: env.NOTION_WEBHOOK_SECRET ?? null,
			dispatch:
				env.DOCS_SYNC_GITHUB_TOKEN === undefined || env.DOCS_SYNC_GITHUB_REPOSITORY === undefined || env.DOCS_SYNC_GITHUB_REF === undefined
					? null
					: { token: env.DOCS_SYNC_GITHUB_TOKEN, repository: env.DOCS_SYNC_GITHUB_REPOSITORY, ref: env.DOCS_SYNC_GITHUB_REF },
			reportToken: env.DOCS_SYNC_REPORT_TOKEN ?? null,
			retentionDays: env.DOCS_SYNC_RUN_RETENTION_DAYS,
		},
	};
}

/** Each sign-in provider is configured when all of its settings are set (the rules refuse a half-configured one). */
export function socialProvidersOf(env: ApiEnv): SocialSignInClientOptions {
	const { SOCIAL_GOOGLE_CLIENT_ID: googleId, SOCIAL_GOOGLE_CLIENT_SECRET: googleSecret } = env;
	const { SOCIAL_APPLE_CLIENT_ID: appleId, SOCIAL_APPLE_TEAM_ID: teamId, SOCIAL_APPLE_KEY_ID: keyId, SOCIAL_APPLE_PRIVATE_KEY: privateKey } = env;
	const { SOCIAL_MICROSOFT_CLIENT_ID: microsoftId, SOCIAL_MICROSOFT_CLIENT_SECRET: microsoftSecret } = env;
	const { SOCIAL_GITHUB_CLIENT_ID: githubId, SOCIAL_GITHUB_CLIENT_SECRET: githubSecret } = env;
	const { SOCIAL_FACEBOOK_APP_ID: appId, SOCIAL_FACEBOOK_APP_SECRET: appSecret } = env;
	return {
		google:
			googleId !== undefined && googleSecret !== undefined ? { clientId: googleId, clientSecret: googleSecret, hostedDomain: env.SOCIAL_GOOGLE_HOSTED_DOMAIN } : undefined,
		apple: appleId !== undefined && teamId !== undefined && keyId !== undefined && privateKey !== undefined ? { clientId: appleId, teamId, keyId, privateKey } : undefined,
		microsoft:
			microsoftId !== undefined && microsoftSecret !== undefined ? { clientId: microsoftId, clientSecret: microsoftSecret, tenant: env.SOCIAL_MICROSOFT_TENANT } : undefined,
		github: githubId !== undefined && githubSecret !== undefined ? { clientId: githubId, clientSecret: githubSecret } : undefined,
		facebook: appId !== undefined && appSecret !== undefined ? { appId, appSecret } : undefined,
	};
}

/** Each gateway is configured when all of its settings are set (the rules refuse a half-configured one). */
function resolvePaymentsConfig(env: ApiEnv, isProduction: boolean): PaymentsConfig {
	const { BILLPLZ_API_KEY: apiKey, BILLPLZ_COLLECTION_ID: collectionId, BILLPLZ_X_SIGNATURE_KEY: xSignatureKey } = env;
	const { CHIP_SECRET_KEY: secretKey, CHIP_BRAND_ID: brandId, CHIP_PUBLIC_KEY: publicKey } = env;
	return {
		billplz:
			apiKey !== undefined && collectionId !== undefined && xSignatureKey !== undefined
				? { apiKey, collectionId, xSignatureKey, sandbox: env.BILLPLZ_SANDBOX ?? !isProduction }
				: null,
		chip: secretKey !== undefined && brandId !== undefined && publicKey !== undefined ? { secretKey, brandId, publicKeyPem: publicKey.replaceAll("\\n", "\n") } : null,
		hitpay:
			env.HITPAY_API_KEY !== undefined && env.HITPAY_SALT !== undefined
				? { apiKey: env.HITPAY_API_KEY, salt: env.HITPAY_SALT, sandbox: env.HITPAY_SANDBOX ?? !isProduction }
				: null,
		fakeSecret: isProduction ? null : (env.PAYMENTS_FAKE_SECRET ?? null),
	};
}

/** Flat env → validated → cross-checked → grouped. */
