// config/api-config/api-env.input.ts — The flat, variable-named input schema: one key per environment variable.
// Part of the API environment contract; `../api-config.schema.ts` is its public entry.

import {
	BooleanFlagEnvSchema,
	CookieDomainEnvSchema,
	DeploymentEnvironmentSchema,
	HttpUrlEnvSchema,
	IanaTimeZoneSchema,
	integerEnvSchema,
	KafkaBrokersEnvSchema,
	NodeEnvSchema,
	optionalIntegerEnvSchema,
	PostgresUrlEnvSchema,
} from "@workspace/shared";
import { KafkaSecurityEnvShape } from "@kit/messaging/kafka";
import { z } from "zod";

import { TrustProxyEnvSchema } from "@kit/http/request-info";
import {
	ApplePrivateKeyEnvSchema,
	SocialMobileReturnSchemesEnvSchema,
	AppVersionEnvSchema,
	GithubRepositoriesEnvSchema,
	BullMqPrefixEnvSchema,
	RedisNamespaceEnvSchema,
	Aes256KeyEnvSchema,
	CdnHostEnvSchema,
	CloudFrontDistributionIdEnvSchema,
	AmqpUrlEnvSchema,
	CorsOriginsEnvSchema,
	RateLimitExemptCidrsEnvSchema,
	PushProviderSchema,
	SmsProviderSchema,
	SmsAllowedCountriesEnvSchema,
	BroadcastBlockedDomainsEnvSchema,
	EmailModeSchema,
	EmailProviderSchema,
	jwtExpiryEnvSchema,
	LoginVerificationModeSchema,
	LogLevelSchema,
	MalwareScannerSettingSchema,
	MfaEncryptionKeysEnvSchema,
	RewardCodeHashKeysEnvSchema,
	RetiredTenantMasterKeysEnvSchema,
	NonEmptyEnvStringSchema,
	OptionalToggleEnvSchema,
	RedisUrlEnvSchema,
	SecretEnvSchema,
	StorageProviderSettingSchema,
	TenantKmsProviderSchema,
	SessionLocationProviderSchema,
	PasswordBreachCheckSchema,
	WebAuthnRpIdEnvSchema,
	AndroidPackageNameEnvSchema,
	AndroidCertFingerprintsEnvSchema,
	AppleAppIdsEnvSchema,
} from "../api-env.fields";
import {
	DEFAULT_ACCESS_TOKEN_STATE_CACHE_MAX_ENTRIES,
	DEFAULT_ACCESS_TOKEN_STATE_CACHE_TTL_MS,
	DEFAULT_AUTHORIZATION_CACHE_TTL_MS,
	DEFAULT_AWS_REGION,
	DEFAULT_BCRYPT_SALT_ROUNDS,
	DEFAULT_BULLMQ_PREFIX,
	DEFAULT_CACHE_MAX_ENTRIES,
	DEFAULT_DB_IDLE_TIMEOUT_MS,
	DEFAULT_DB_POOL_MAX,
	DEFAULT_EMAIL_ATTEMPTS,
	DEFAULT_EMAIL_TIMEOUT_MS,
	DEFAULT_GITHUB_CACHE_TTL_MS,
	DEFAULT_BACKUP_PG_DUMP_DOCKER_IMAGE,
	DEFAULT_EXECUTABLE_SEARCH_PATH,
	DEFAULT_GITHUB_REQUEST_TIMEOUT_MS,
	DEFAULT_HOST,
	DEFAULT_JWT_ACCESS_EXPIRY,
	DEFAULT_JWT_REFRESH_EXPIRY,
	DEFAULT_KAFKA_DELIVERY_TIMEOUT_MS,
	DEFAULT_MAILPIT_URL,
	DEFAULT_MEMORY_LEAK_GROWTH_THRESHOLD_MB,
	DEFAULT_MEMORY_LEAK_WARMUP_MS,
	DEFAULT_MEMORY_LEAK_WINDOW_MS,
	DEFAULT_TRANSACTION_LOG_DIR,
	DEFAULT_TRANSACTION_LOG_RETENTION_DAYS,
	DEFAULT_MESSAGING_CLIENT_ID,
	DEFAULT_MFA_ENROLLMENT_DEADLINE_MS,
	DEFAULT_MFA_RECOVERY_DELAY_MS,
	DEFAULT_MFA_STEP_UP_TTL_MS,
	DEFAULT_MOBILE_MIN_SUPPORTED_VERSION,
	DEFAULT_OBSERVE_SERVICE_ID,
	DEFAULT_PORT,
	DEFAULT_SECURITY_COUNTER_MAX_KEYS,
	DEFAULT_RATE_LIMIT_API_KEY_BURST,
	DEFAULT_RATE_LIMIT_API_KEY_RATE_PER_SECOND,
	DEFAULT_RATE_LIMIT_EXPECTED_INSTANCES,
	DEFAULT_RATE_LIMIT_TENANT_BURST,
	DEFAULT_RATE_LIMIT_TENANT_RATE_PER_SECOND,
	DEFAULT_CACHE_MEMORY_ALERT_PERCENT,
	DEFAULT_SMS_DAILY_LIMIT_PER_RECIPIENT,
	DEFAULT_SMS_DAILY_LIMIT_PER_TENANT,
	MAX_PERCENT,
	DEFAULT_SESSION_LOCATION_TIMEOUT_MS,
	DEFAULT_SHUTDOWN_TIMEOUT_MS,
	DEFAULT_TENANT_MASTER_KEY_VERSION,
	DEFAULT_THROTTLE_DEFAULT_LIMIT,
	DEFAULT_THROTTLE_STRICT_LIMIT,
	DEFAULT_THROTTLE_TTL_MS,
	DEFAULT_USER_SESSION_CACHE_TTL_MS,
	DEFAULT_WEBHOOK_RATE_LIMIT_PER_MINUTE,
	DEFAULT_DOCS_SYNC_RUN_RETENTION_DAYS,
	DEFAULT_INBOUND_WEBHOOK_RETENTION_DAYS,
	DOCS_SYNC_REPORT_TOKEN_MIN_LENGTH,
	MIN_DOCS_SYNC_RUN_RETENTION_DAYS,
	MIN_INBOUND_WEBHOOK_RETENTION_DAYS,
	GITHUB_WEBHOOK_SECRET_MIN_LENGTH,
	MAX_BCRYPT_SALT_ROUNDS,
	MAX_EMAIL_ATTEMPTS,
	MAX_GITHUB_CACHE_TTL_MS,
	MAX_GITHUB_REQUEST_TIMEOUT_MS,
	MAX_SESSION_LOCATION_TIMEOUT_MS,
	MAX_TCP_PORT,
	MIN_BCRYPT_SALT_ROUNDS,
	MIN_EMAIL_TIMEOUT_MS,
	MIN_KAFKA_DELIVERY_TIMEOUT_MS,
	MIN_MEMORY_LEAK_WINDOW_MS,
	MIN_THROTTLE_TTL_MS,
} from "./api-config.defaults";

// ── Flat input schema (keys are the variable names) ────────────────────────

/**
 * Not strict: `process.env` carries the whole OS environment (PATH, HOME, …),
 * so unknown keys are ignored rather than rejected.
 */
export const ApiEnvInputSchema = z.object({
	// Runtime
	NODE_ENV: NodeEnvSchema,
	APP_NAME: NonEmptyEnvStringSchema,
	/** The role this deployment plays (ADR 087): required in a production build, `development` otherwise. */
	DEPLOYMENT_ENVIRONMENT: DeploymentEnvironmentSchema.optional(),

	// HTTP server
	HOST: NonEmptyEnvStringSchema.default(DEFAULT_HOST),
	PORT: integerEnvSchema({ min: 1, max: MAX_TCP_PORT, defaultValue: DEFAULT_PORT }),
	API_PUBLIC_URL: HttpUrlEnvSchema.optional(),
	TRUST_PROXY: TrustProxyEnvSchema,
	CORS_ORIGINS: CorsOriginsEnvSchema,
	COOKIE_DOMAIN: CookieDomainEnvSchema.optional(),
	SECURITY_HARDENING_ENABLED: OptionalToggleEnvSchema,
	SWAGGER_ENABLED: OptionalToggleEnvSchema,
	SHUTDOWN_TIMEOUT_MS: integerEnvSchema({ min: 1, defaultValue: DEFAULT_SHUTDOWN_TIMEOUT_MS }),

	// Frontend origins used in email links
	APP_URL: HttpUrlEnvSchema,
	ADMIN_APP_URL: HttpUrlEnvSchema,
	MERCHANT_APP_URL: HttpUrlEnvSchema,

	// Database
	DATABASE_URL: PostgresUrlEnvSchema,
	DATABASE_SESSION_URL: PostgresUrlEnvSchema.optional(),
	DB_POOL_MAX: integerEnvSchema({ min: 2, defaultValue: DEFAULT_DB_POOL_MAX }),
	DB_IDLE_TIMEOUT_MS: integerEnvSchema({ min: 0, defaultValue: DEFAULT_DB_IDLE_TIMEOUT_MS }),

	// Auth / JWT
	JWT_ACCESS_SECRET: SecretEnvSchema,
	JWT_ACCESS_EXPIRY: jwtExpiryEnvSchema(DEFAULT_JWT_ACCESS_EXPIRY),
	JWT_REFRESH_SECRET: SecretEnvSchema,
	JWT_REFRESH_EXPIRY: jwtExpiryEnvSchema(DEFAULT_JWT_REFRESH_EXPIRY),
	EMAIL_VERIFICATION_SECRET: SecretEnvSchema,
	TWO_FACTOR_PENDING_SECRET: SecretEnvSchema,
	TWO_FACTOR_ISSUER: NonEmptyEnvStringSchema.optional(),
	// Passkeys (ADR 080): the relying party is derived from COOKIE_DOMAIN / APP_URL unless set
	WEBAUTHN_RP_ID: WebAuthnRpIdEnvSchema.optional(),
	WEBAUTHN_ANDROID_PACKAGE_NAME: AndroidPackageNameEnvSchema.optional(),
	WEBAUTHN_ANDROID_CERT_FINGERPRINTS: AndroidCertFingerprintsEnvSchema.optional(),
	WEBAUTHN_APPLE_APP_IDS: AppleAppIdsEnvSchema.optional(),
	// Social sign-in (@kit/social-sign-in): each provider is on when all of its variables are set.
	SOCIAL_GOOGLE_CLIENT_ID: NonEmptyEnvStringSchema.optional(),
	SOCIAL_GOOGLE_CLIENT_SECRET: NonEmptyEnvStringSchema.optional(),
	SOCIAL_GOOGLE_HOSTED_DOMAIN: NonEmptyEnvStringSchema.optional(),
	SOCIAL_APPLE_CLIENT_ID: NonEmptyEnvStringSchema.optional(),
	SOCIAL_APPLE_TEAM_ID: NonEmptyEnvStringSchema.optional(),
	SOCIAL_APPLE_KEY_ID: NonEmptyEnvStringSchema.optional(),
	SOCIAL_APPLE_PRIVATE_KEY: ApplePrivateKeyEnvSchema.optional(),
	SOCIAL_MICROSOFT_CLIENT_ID: NonEmptyEnvStringSchema.optional(),
	SOCIAL_MICROSOFT_CLIENT_SECRET: NonEmptyEnvStringSchema.optional(),
	SOCIAL_MICROSOFT_TENANT: NonEmptyEnvStringSchema.optional(),
	SOCIAL_GITHUB_CLIENT_ID: NonEmptyEnvStringSchema.optional(),
	SOCIAL_GITHUB_CLIENT_SECRET: NonEmptyEnvStringSchema.optional(),
	SOCIAL_FACEBOOK_APP_ID: NonEmptyEnvStringSchema.optional(),
	SOCIAL_FACEBOOK_APP_SECRET: NonEmptyEnvStringSchema.optional(),
	SOCIAL_SIGN_IN_MOBILE_SCHEMES: SocialMobileReturnSchemesEnvSchema.optional(),
	LOGIN_VERIFICATION_MODE: LoginVerificationModeSchema.default("new-device"),
	PASSWORD_BREACH_CHECK: PasswordBreachCheckSchema.default("hibp"),
	// ── Payments (ADR 020): each gateway is on when all of its settings are set ──
	BILLPLZ_API_KEY: SecretEnvSchema.optional(),
	BILLPLZ_COLLECTION_ID: NonEmptyEnvStringSchema.optional(),
	BILLPLZ_X_SIGNATURE_KEY: SecretEnvSchema.optional(),
	BILLPLZ_SANDBOX: OptionalToggleEnvSchema,
	CHIP_SECRET_KEY: SecretEnvSchema.optional(),
	CHIP_BRAND_ID: NonEmptyEnvStringSchema.optional(),
	/** The company public key CHIP signs success callbacks with (PEM; `\n` for line breaks). */
	CHIP_PUBLIC_KEY: NonEmptyEnvStringSchema.optional(),
	HITPAY_API_KEY: SecretEnvSchema.optional(),
	/** The salt of the webhook endpoint registered in HitPay's dashboard: it signs `Hitpay-Signature`. */
	HITPAY_SALT: SecretEnvSchema.optional(),
	HITPAY_SANDBOX: OptionalToggleEnvSchema,
	/** The fake gateway's callback signing secret: development and tests only. */
	PAYMENTS_FAKE_SECRET: SecretEnvSchema.optional(),
	/** Outgoing webhooks (ADR 082): the key ring endpoint signing secrets are encrypted with; unset = webhooks are off. */
	WEBHOOK_SECRET_ENCRYPTION_KEYS: MfaEncryptionKeysEnvSchema.optional(),
	/** Lets an endpoint be `http://localhost` / a loopback address (development and tests only; refused in production). */
	WEBHOOK_ALLOW_LOOPBACK_URLS: BooleanFlagEnvSchema,
	/** Days a received webhook (ADR 081) is kept before the hourly prune deletes it; at least a week (the replay guard). */
	INBOUND_WEBHOOK_RETENTION_DAYS: integerEnvSchema({ min: MIN_INBOUND_WEBHOOK_RETENTION_DAYS, defaultValue: DEFAULT_INBOUND_WEBHOOK_RETENTION_DAYS }),
	BCRYPT_SALT_ROUNDS: integerEnvSchema({ min: MIN_BCRYPT_SALT_ROUNDS, max: MAX_BCRYPT_SALT_ROUNDS, defaultValue: DEFAULT_BCRYPT_SALT_ROUNDS }),

	// MFA / encryption
	MFA_ENCRYPTION_KEYS: MfaEncryptionKeysEnvSchema,
	MFA_ENROLLMENT_DEADLINE_MS: integerEnvSchema({ min: 1, defaultValue: DEFAULT_MFA_ENROLLMENT_DEADLINE_MS }),
	MFA_RECOVERY_DELAY_MS: integerEnvSchema({ min: 1, defaultValue: DEFAULT_MFA_RECOVERY_DELAY_MS }),
	MFA_STEP_UP_TTL_MS: integerEnvSchema({ min: 1, defaultValue: DEFAULT_MFA_STEP_UP_TTL_MS }),
	TENANT_ENCRYPTION_MASTER_KEY: Aes256KeyEnvSchema,
	TENANT_ENCRYPTION_MASTER_KEY_VERSION: integerEnvSchema({ min: 1, defaultValue: DEFAULT_TENANT_MASTER_KEY_VERSION }),
	TENANT_ENCRYPTION_PREVIOUS_MASTER_KEYS: RetiredTenantMasterKeysEnvSchema.optional(),
	TENANT_KMS_PROVIDER: TenantKmsProviderSchema.optional(),
	TENANT_JOB_HMAC_SECRET: SecretEnvSchema.optional(),
	REWARD_CODE_HASH_KEYS: RewardCodeHashKeysEnvSchema,

	// Mobile app (ADR 033)
	MOBILE_MIN_SUPPORTED_VERSION: AppVersionEnvSchema.default(DEFAULT_MOBILE_MIN_SUPPORTED_VERSION),

	// Device sessions (docs/technical/mobile/mobile-app.md §8.7)
	SESSION_LOCATION_PROVIDER: SessionLocationProviderSchema.default("none"),
	SESSION_LOCATION_TIMEOUT_MS: integerEnvSchema({ min: 1, max: MAX_SESSION_LOCATION_TIMEOUT_MS, defaultValue: DEFAULT_SESSION_LOCATION_TIMEOUT_MS }),

	// GitHub contributions (docs/technical/github-contributions.md)
	GITHUB_TOKEN: NonEmptyEnvStringSchema.optional(),
	GITHUB_REPOSITORIES: GithubRepositoriesEnvSchema.optional(),
	GITHUB_REQUEST_TIMEOUT_MS: integerEnvSchema({ min: 1, max: MAX_GITHUB_REQUEST_TIMEOUT_MS, defaultValue: DEFAULT_GITHUB_REQUEST_TIMEOUT_MS }),
	GITHUB_CACHE_TTL_MS: integerEnvSchema({ min: 1, max: MAX_GITHUB_CACHE_TTL_MS, defaultValue: DEFAULT_GITHUB_CACHE_TTL_MS }),
	// GitHub pull requests with each admin's own token (docs/adr/052-github-pull-requests.md)
	GITHUB_CREDENTIAL_ENCRYPTION_KEYS: MfaEncryptionKeysEnvSchema.optional(),
	// Live pull-request updates: GitHub's webhook receiver, as GitHub must reach it, and the shared secret it signs with.
	GITHUB_WEBHOOK_URL: HttpUrlEnvSchema.optional(),
	GITHUB_WEBHOOK_SECRET: z
		.string()
		.min(GITHUB_WEBHOOK_SECRET_MIN_LENGTH, { error: `must be at least ${String(GITHUB_WEBHOOK_SECRET_MIN_LENGTH)} characters (openssl rand -hex 32)` })
		.optional(),

	// Docs publishing (docs/adr/084-docs-sync-sources.md)
	// The verification token Notion signs its webhooks with; set it after copying it from the Operations console.
	NOTION_WEBHOOK_SECRET: NonEmptyEnvStringSchema.optional(),
	// A GitHub credential with the Actions permission only, and the workflow it starts. All three, or none.
	DOCS_SYNC_GITHUB_TOKEN: NonEmptyEnvStringSchema.optional(),
	DOCS_SYNC_GITHUB_REPOSITORY: NonEmptyEnvStringSchema.optional(),
	DOCS_SYNC_GITHUB_REF: NonEmptyEnvStringSchema.optional(),
	// The bearer token the sync reports its runs with.
	DOCS_SYNC_REPORT_TOKEN: z
		.string()
		.min(DOCS_SYNC_REPORT_TOKEN_MIN_LENGTH, { error: `must be at least ${String(DOCS_SYNC_REPORT_TOKEN_MIN_LENGTH)} characters (openssl rand -hex 32)` })
		.optional(),
	DOCS_SYNC_RUN_RETENTION_DAYS: integerEnvSchema({ min: MIN_DOCS_SYNC_RUN_RETENTION_DAYS, defaultValue: DEFAULT_DOCS_SYNC_RUN_RETENTION_DAYS }),

	// Operations console (docs/adr/068-platform-operations-console.md)
	// Each cloud's read-only API token: the console shows that provider's view of its servers.
	DIGITALOCEAN_TOKEN: NonEmptyEnvStringSchema.optional(),
	LINODE_TOKEN: NonEmptyEnvStringSchema.optional(),
	VULTR_API_KEY: NonEmptyEnvStringSchema.optional(),
	HCLOUD_TOKEN: NonEmptyEnvStringSchema.optional(),
	// The backup's own read-only login (BYPASSRLS; `pnpm --filter @workspace/api db:provision-backup-login`).
	BACKUP_DATABASE_URL: PostgresUrlEnvSchema.optional(),
	RESTORE_DRILL_DATABASE_URL: PostgresUrlEnvSchema.optional(),
	// The image `pg_dump` runs from when the installed one is older than the server.
	BACKUP_PG_DUMP_DOCKER_IMAGE: NonEmptyEnvStringSchema.default(DEFAULT_BACKUP_PG_DUMP_DOCKER_IMAGE),
	// Where the backup looks up `pg_dump` and `docker` (the process's own search path).
	PATH: NonEmptyEnvStringSchema.default(DEFAULT_EXECUTABLE_SEARCH_PATH),
	// Load tests are off unless enabled; in production they also need the explicit override.
	LOAD_TESTING_ENABLED: BooleanFlagEnvSchema,
	LOAD_TESTING_ALLOW_PRODUCTION: BooleanFlagEnvSchema,
	// The address the load runner drives (default: API_PUBLIC_URL, else this API's own address).
	LOAD_TEST_TARGET_URL: HttpUrlEnvSchema.optional(),

	// Email
	EMAIL_MODE: EmailModeSchema.default("send"),
	EMAIL_PROVIDER: EmailProviderSchema.default("resend"),
	// Notifications (ADR 070)
	PUSH_PROVIDER: PushProviderSchema.optional(),
	SMS_PROVIDER: SmsProviderSchema.optional(),
	FCM_SERVICE_ACCOUNT_JSON: NonEmptyEnvStringSchema.optional(),
	APNS_KEY_ID: NonEmptyEnvStringSchema.optional(),
	APNS_TEAM_ID: NonEmptyEnvStringSchema.optional(),
	APNS_BUNDLE_ID: NonEmptyEnvStringSchema.optional(),
	APNS_PRIVATE_KEY: NonEmptyEnvStringSchema.optional(),
	APNS_ENVIRONMENT: z.enum(["sandbox", "production"]).default("sandbox"),
	TWILIO_ACCOUNT_SID: NonEmptyEnvStringSchema.optional(),
	TWILIO_AUTH_TOKEN: NonEmptyEnvStringSchema.optional(),
	TWILIO_MESSAGING_SERVICE_SID: NonEmptyEnvStringSchema.optional(),
	SMS_ALLOWED_COUNTRIES: SmsAllowedCountriesEnvSchema.optional(),
	SMS_DAILY_LIMIT_PER_RECIPIENT: integerEnvSchema({ min: 1, defaultValue: DEFAULT_SMS_DAILY_LIMIT_PER_RECIPIENT }),
	SMS_DAILY_LIMIT_PER_TENANT: integerEnvSchema({ min: 1, defaultValue: DEFAULT_SMS_DAILY_LIMIT_PER_TENANT }),
	NOTIFICATIONS_ENCRYPTION_KEYS: MfaEncryptionKeysEnvSchema.optional(),
	BROADCAST_BLOCKED_LINK_DOMAINS: BroadcastBlockedDomainsEnvSchema.optional(),
	RESEND_API_KEY: NonEmptyEnvStringSchema.optional(),
	MAILPIT_URL: HttpUrlEnvSchema.default(DEFAULT_MAILPIT_URL),
	EMAIL_FROM_ADDRESS: z.email({ error: "must be an email address" }),
	EMAIL_REPLY_TO: z.email({ error: "must be an email address" }).optional(),
	EMAIL_TEST_TO: z.email({ error: "must be an email address" }).optional(),
	EMAIL_MAX_ATTEMPTS: integerEnvSchema({ min: 1, max: MAX_EMAIL_ATTEMPTS, defaultValue: DEFAULT_EMAIL_ATTEMPTS }),
	EMAIL_TIMEOUT_MS: integerEnvSchema({ min: MIN_EMAIL_TIMEOUT_MS, defaultValue: DEFAULT_EMAIL_TIMEOUT_MS }),
	EMAIL_RATE_LIMIT_PER_MINUTE: integerEnvSchema({ min: 0, defaultValue: 0 }),
	RESEND_WEBHOOK_SECRET: NonEmptyEnvStringSchema.optional(),
	WEBHOOK_RATE_LIMIT_PER_MINUTE: integerEnvSchema({ min: 0, defaultValue: DEFAULT_WEBHOOK_RATE_LIMIT_PER_MINUTE }),

	// Rate limits / caches
	THROTTLE_DEFAULT_LIMIT: integerEnvSchema({ min: 1, defaultValue: DEFAULT_THROTTLE_DEFAULT_LIMIT }),
	THROTTLE_STRICT_LIMIT: integerEnvSchema({ min: 1, defaultValue: DEFAULT_THROTTLE_STRICT_LIMIT }),
	THROTTLE_TTL_MS: integerEnvSchema({ min: MIN_THROTTLE_TTL_MS, defaultValue: DEFAULT_THROTTLE_TTL_MS }),
	SECURITY_COUNTER_MAX_KEYS: integerEnvSchema({ min: 1, defaultValue: DEFAULT_SECURITY_COUNTER_MAX_KEYS }),
	RATE_LIMIT_EXPECTED_INSTANCES: integerEnvSchema({ min: 1, defaultValue: DEFAULT_RATE_LIMIT_EXPECTED_INSTANCES }),
	RATE_LIMIT_TENANT_RATE_PER_SECOND: integerEnvSchema({ min: 1, defaultValue: DEFAULT_RATE_LIMIT_TENANT_RATE_PER_SECOND }),
	RATE_LIMIT_TENANT_BURST: integerEnvSchema({ min: 1, defaultValue: DEFAULT_RATE_LIMIT_TENANT_BURST }),
	RATE_LIMIT_API_KEY_RATE_PER_SECOND: integerEnvSchema({ min: 1, defaultValue: DEFAULT_RATE_LIMIT_API_KEY_RATE_PER_SECOND }),
	RATE_LIMIT_API_KEY_BURST: integerEnvSchema({ min: 1, defaultValue: DEFAULT_RATE_LIMIT_API_KEY_BURST }),
	RATE_LIMIT_EXEMPT_CIDRS: RateLimitExemptCidrsEnvSchema.optional(),
	AUTHORIZATION_CACHE_TTL_MS: integerEnvSchema({ min: 1, defaultValue: DEFAULT_AUTHORIZATION_CACHE_TTL_MS }),
	AUTHORIZATION_CACHE_MAX_ENTRIES: integerEnvSchema({ min: 1, defaultValue: DEFAULT_CACHE_MAX_ENTRIES }),
	USER_SESSION_CACHE_TTL_MS: integerEnvSchema({ min: 1, defaultValue: DEFAULT_USER_SESSION_CACHE_TTL_MS }),
	USER_SESSION_CACHE_MAX_ENTRIES: integerEnvSchema({ min: 1, defaultValue: DEFAULT_CACHE_MAX_ENTRIES }),
	ACCESS_TOKEN_STATE_CACHE_TTL_MS: integerEnvSchema({ min: 1, defaultValue: DEFAULT_ACCESS_TOKEN_STATE_CACHE_TTL_MS }),
	ACCESS_TOKEN_STATE_CACHE_MAX_ENTRIES: integerEnvSchema({ min: 1, defaultValue: DEFAULT_ACCESS_TOKEN_STATE_CACHE_MAX_ENTRIES }),
	CACHE_ENCRYPTION_KEYS: MfaEncryptionKeysEnvSchema.optional(),
	CACHE_MEMORY_ALERT_PERCENT: integerEnvSchema({ min: 1, max: MAX_PERCENT, defaultValue: DEFAULT_CACHE_MEMORY_ALERT_PERCENT }),

	// Redis / Kafka / RabbitMQ
	REDIS_URL: RedisUrlEnvSchema.optional(),
	KAFKA_BROKERS: KafkaBrokersEnvSchema.optional(),
	RABBITMQ_URL: AmqpUrlEnvSchema.optional(),
	MESSAGING_CLIENT_ID: NonEmptyEnvStringSchema.default(DEFAULT_MESSAGING_CLIENT_ID),
	MESSAGING_CONNECTION_NAME: NonEmptyEnvStringSchema.default(DEFAULT_MESSAGING_CLIENT_ID),
	BULLMQ_PREFIX: BullMqPrefixEnvSchema.default(DEFAULT_BULLMQ_PREFIX),
	REDIS_NAMESPACE: RedisNamespaceEnvSchema.optional(),
	...KafkaSecurityEnvShape,
	KAFKA_DELIVERY_TIMEOUT_MS: integerEnvSchema({ min: MIN_KAFKA_DELIVERY_TIMEOUT_MS, defaultValue: DEFAULT_KAFKA_DELIVERY_TIMEOUT_MS }),

	// Object storage
	STORAGE_PROVIDER: StorageProviderSettingSchema.optional(),
	STORAGE_PRIVATE_CONTAINER: NonEmptyEnvStringSchema.optional(),
	STORAGE_PUBLIC_CONTAINER: NonEmptyEnvStringSchema.optional(),
	STORAGE_S3_BUCKET: NonEmptyEnvStringSchema.optional(),
	STORAGE_S3_PRIVATE_BUCKET: NonEmptyEnvStringSchema.optional(),
	STORAGE_S3_PUBLIC_BUCKET: NonEmptyEnvStringSchema.optional(),
	STORAGE_CLOUDFRONT_PUBLIC_DOMAIN: CdnHostEnvSchema.optional(),
	STORAGE_CLOUDFRONT_DISTRIBUTION_ID: CloudFrontDistributionIdEnvSchema.optional(),
	FIREBASE_PROJECT_ID: NonEmptyEnvStringSchema.optional(),
	FIREBASE_STORAGE_BUCKET: NonEmptyEnvStringSchema.optional(),
	AWS_REGION: NonEmptyEnvStringSchema.default(DEFAULT_AWS_REGION),
	// Static AWS keys are never read by our code: the AWS SDK's default
	// credential chain picks them up from the environment. They are declared
	// here only so the cross-field rules can allow them for local development
	// and reject them on a deployed production environment (IAM role only).
	AWS_ACCESS_KEY_ID: NonEmptyEnvStringSchema.optional(),
	AWS_SECRET_ACCESS_KEY: NonEmptyEnvStringSchema.optional(),
	STORAGE_DOWNLOAD_TTL_SECONDS: optionalIntegerEnvSchema({ min: 1 }),
	KYB_DOCUMENT_DOWNLOAD_TTL_SECONDS: optionalIntegerEnvSchema({ min: 1 }),
	STORAGE_PHYSICAL_DELETE_DELAY_MS: optionalIntegerEnvSchema({ min: 1 }),
	STORAGE_PROCESSING_CALLBACK_SECRET: SecretEnvSchema.optional(),
	MALWARE_SCANNER: MalwareScannerSettingSchema,

	// Observability
	LOG_LEVEL: LogLevelSchema.optional(),
	MEMORY_MONITORING: BooleanFlagEnvSchema,
	MEMORY_LEAK_WARMUP_MS: integerEnvSchema({ min: 0, defaultValue: DEFAULT_MEMORY_LEAK_WARMUP_MS }),
	MEMORY_LEAK_WINDOW_MS: integerEnvSchema({ min: MIN_MEMORY_LEAK_WINDOW_MS, defaultValue: DEFAULT_MEMORY_LEAK_WINDOW_MS }),
	MEMORY_LEAK_GROWTH_THRESHOLD_MB: integerEnvSchema({ min: 1, defaultValue: DEFAULT_MEMORY_LEAK_GROWTH_THRESHOLD_MB }),
	TRANSACTION_LOG_ENABLED: OptionalToggleEnvSchema,
	TRANSACTION_LOG_DIR: NonEmptyEnvStringSchema.default(DEFAULT_TRANSACTION_LOG_DIR),
	TRANSACTION_LOG_RETENTION_DAYS: integerEnvSchema({ min: 1, defaultValue: DEFAULT_TRANSACTION_LOG_RETENTION_DAYS }),
	TRANSACTION_LOG_TIME_ZONE: NonEmptyEnvStringSchema.pipe(IanaTimeZoneSchema).optional(),
	OBSERVE_ENABLED: OptionalToggleEnvSchema,
	OBSERVE_APP_KEY: NonEmptyEnvStringSchema.optional(),
	OBSERVE_APP_SECRET: NonEmptyEnvStringSchema.optional(),
	OBSERVE_SERVICE_ID: NonEmptyEnvStringSchema.default(DEFAULT_OBSERVE_SERVICE_ID),

	// Tenancy
	TENANCY_ENABLED: BooleanFlagEnvSchema,
	/** Id of the real tenant a single-tenant deployment serves (required when TENANCY_ENABLED is off). */
	DEFAULT_TENANT_ID: z.uuid({ error: "must be the id (uuid) of an existing tenant" }).optional(),
});

/** The validated flat environment, before grouping. */
export type ApiEnv = z.output<typeof ApiEnvInputSchema>;
