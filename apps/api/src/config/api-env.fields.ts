// ============================================
// config/api-env.fields.ts - Field schemas used only by the API env schema
// ============================================
// Generic building blocks (URLs, integers, lists, NODE_ENV …) live in
// `@workspace/shared` (runtime/app-env.ts) because several apps use them.
// The schemas here encode API-only formats: secrets, AES keys, JWT expiry,
// the legacy 0/1 toggles, and the closed option sets of API features.

import {
	AppVersionSchema,
	commaSeparatedEnvSchema,
	GithubRepositoryParamsSchema,
	HttpUrlEnvSchema,
	JsonValueSchema,
	type GithubRepositoryParams,
	type JsonValue,
} from "@workspace/shared";
import { z } from "zod";

// ── Toggles ────────────────────────────────────────────────────────────────

/** Spellings accepted by the API's on/off switches (`TRUST_PROXY=1`, `SWAGGER_ENABLED=false`, …). */
export const ToggleValueSchema = z.enum(["0", "1", "false", "true"], { error: "must be one of 0, 1, false, true" });

/**
 * On/off switch. Unset stays `undefined` so the caller can apply an
 * environment-dependent default (e.g. Swagger on in development, off in
 * production). Any other spelling fails fast instead of being guessed.
 */
export const OptionalToggleEnvSchema = z
	.string()
	.trim()
	.toLowerCase()
	.pipe(ToggleValueSchema)
	.transform((value: z.output<typeof ToggleValueSchema>): boolean => value === "1" || value === "true")
	.optional();

// ── Secrets ────────────────────────────────────────────────────────────────

/** Minimum length for an HMAC / JWT signing secret. */
export const MIN_SECRET_LENGTH = 32;

/** The placeholder shipped in `.env.example` files — never a real secret. */
const PLACEHOLDER_SECRET_PATTERN = /change-me/i;

const GENERATE_SECRETS_HINT = "generate one with: pnpm tools secrets:generate apps/api/.env";

/**
 * A signing secret: at least {@link MIN_SECRET_LENGTH} characters and not
 * the documented placeholder. There is deliberately NO default anywhere —
 * a missing secret stops the API from booting in every environment.
 */
export const SecretEnvSchema = z
	.string()
	.min(MIN_SECRET_LENGTH, `must be at least ${String(MIN_SECRET_LENGTH)} characters (${GENERATE_SECRETS_HINT})`)
	.refine((value: string): boolean => !PLACEHOLDER_SECRET_PATTERN.test(value), {
		error: `is still the .env.example placeholder (${GENERATE_SECRETS_HINT})`,
	});

/** AES-256 needs exactly 32 bytes of key material. */
export const AES_256_KEY_BYTES = 32;

/** Standard base64 that decodes to exactly {@link AES_256_KEY_BYTES} bytes (`openssl rand -base64 32`). */
export const Aes256KeyEnvSchema = z
	.base64({ error: "must be standard base64 (generate with: openssl rand -base64 32)" })
	.refine((value: string): boolean => Buffer.from(value, "base64").length === AES_256_KEY_BYTES, {
		error: `must decode to exactly ${String(AES_256_KEY_BYTES)} bytes (generate with: openssl rand -base64 32)`,
	});

const KEY_VERSION_PATTERN = /^[1-9]\d*$/;

function isJsonText(raw: string): boolean {
	try {
		JSON.parse(raw);
		return true;
	} catch {
		return false;
	}
}

function parseJsonText(raw: string): JsonValue {
	return JsonValueSchema.parse(JSON.parse(raw));
}

/**
 * `MFA_ENCRYPTION_KEYS`: JSON object mapping a positive key version to
 * base64 AES-256 key material, e.g. `{"1":"<openssl rand -base64 32>"}`.
 * The highest version encrypts; older versions stay for decryption.
 */
export const MfaEncryptionKeysEnvSchema = z
	.string()
	.refine(isJsonText, { error: 'must be a JSON object such as {"1":"<base64 key>"}' })
	.transform(parseJsonText)
	.pipe(
		z
			.record(z.string().regex(KEY_VERSION_PATTERN, "key versions must be positive integers"), Aes256KeyEnvSchema)
			.refine((keys: Record<string, string>): boolean => Object.keys(keys).length > 0, { error: "must contain at least one key version" }),
	)
	.transform((keys: Record<string, string>): Readonly<Record<number, string>> => Object.fromEntries(Object.entries(keys)));

/**
 * `TENANT_ENCRYPTION_PREVIOUS_MASTER_KEYS`: retired tenant key-encryption keys
 * that may still unwrap data keys until `pnpm db:rewrap-tenant-keys` moves
 * them to the current version — same JSON shape as `MFA_ENCRYPTION_KEYS`.
 */
export const RetiredTenantMasterKeysEnvSchema = MfaEncryptionKeysEnvSchema;

/**
 * `REWARD_CODE_HASH_KEYS`: HMAC-SHA256 key ring for reward QR tokens and
 * backup codes — same JSON shape as `MFA_ENCRYPTION_KEYS` (version → base64 of
 * 32 bytes). The highest version hashes new codes; every version is tried on
 * lookup, so a rotation never invalidates codes already issued.
 */
export const RewardCodeHashKeysEnvSchema = MfaEncryptionKeysEnvSchema;

/**
 * Key-management provider that wraps tenant data keys. `local` keeps the KEK
 * in the environment (development / self-hosted); a managed KMS provider is
 * added here together with its adapter.
 */
export const TenantKmsProviderSchema = z.enum(["local"]);
export type TenantKmsProvider = z.output<typeof TenantKmsProviderSchema>;

/**
 * Where the location of a device session comes from (`SessionLocationResolver`,
 * docs/technical/mobile/mobile-app.md §8.7). `none` resolves nothing and the
 * location stays hidden; a GeoIP provider (MaxMind GeoLite2, a lookup API) is
 * added here together with its adapter — choosing one is a pending decision.
 */
export const SessionLocationProviderSchema = z.enum(["none"]);

/**
 * Where new passwords are checked against known data breaches (sign-up, reset, change, invite and
 * onboarding registration). `hibp` asks Have I Been Pwned's range API with only the first 5 hex
 * characters of the password's SHA-1 (k-anonymity), failing open (logged) when it can't be reached;
 * `off` skips the check (automated tests, air-gapped deployments).
 */
export const PasswordBreachCheckSchema = z.enum(["hibp", "off"]);
export type PasswordBreachCheck = z.output<typeof PasswordBreachCheckSchema>;
export type SessionLocationProvider = z.output<typeof SessionLocationProviderSchema>;

// ── Formats ────────────────────────────────────────────────────────────────

const JWT_EXPIRY_PATTERN = /^[1-9]\d*[smhd]?$/;

/** Token lifetime understood by `expiryToMilliseconds` of `@kit/auth-session`: `<n>` minutes or `<n>s|m|h|d`. */
export function jwtExpiryEnvSchema(defaultValue: string): z.ZodType<string, string | undefined> {
	return z.string().trim().regex(JWT_EXPIRY_PATTERN, 'must be a positive duration such as "15m", "12h" or "7d"').default(defaultValue);
}

// ── Passkeys (WebAuthn, ADR 080) ───────────────────────────────────────────

/** A DNS host name: lower-case labels joined by dots, no scheme, port, path or leading dot. */
const HOST_NAME_PATTERN = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/** `WEBAUTHN_RP_ID`: the passkey relying party id — a host name every client app's host is, or ends with. */
export const WebAuthnRpIdEnvSchema = z
	.string()
	.trim()
	.toLowerCase()
	.regex(HOST_NAME_PATTERN, "must be a bare host name such as example.com (no scheme, port, path or leading dot)");

/** `WEBAUTHN_ANDROID_PACKAGE_NAME`: the Android application id allowed to use this site's passkeys. */
export const AndroidPackageNameEnvSchema = z
	.string()
	.regex(/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/, "must be an Android application id such as com.example.app");

/** One SHA-256 signing-certificate fingerprint as Android tooling prints it: 32 upper-case hex pairs joined by colons. */
const SHA256_FINGERPRINT_PATTERN = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** `WEBAUTHN_ANDROID_CERT_FINGERPRINTS`: comma-separated SHA-256 fingerprints of the Android app's signing certificates. */
export const AndroidCertFingerprintsEnvSchema = commaSeparatedEnvSchema(
	z.string().regex(SHA256_FINGERPRINT_PATTERN, "must be a SHA-256 fingerprint such as 14:6D:…:A8 (32 upper-case hex pairs)"),
);

/** `WEBAUTHN_APPLE_APP_IDS`: comma-separated `TEAMID.bundle.id` of each iOS app allowed to use this site's passkeys. */
export const AppleAppIdsEnvSchema = commaSeparatedEnvSchema(z.string().regex(/^[A-Z0-9]{10}\.[A-Za-z0-9.-]+$/, "must be TEAMID.bundle.id such as ABCDE12345.com.example.app"));

// ── Social sign-in (@kit/social-sign-in) ─────────────────────────────────────

/** A URL scheme as RFC 3986 allows it: a lower-case letter, then letters, digits, `+`, `-` or `.`. */
const URL_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*$/;

/**
 * `SOCIAL_SIGN_IN_MOBILE_SCHEMES`: the app schemes a phone sign-in may be sent back to (the build's `MOBILE_SCHEME`,
 * and `exp` for Expo Go in development). Never `http`/`https`: a phone return URL must open the app.
 */
export const SocialMobileReturnSchemesEnvSchema = commaSeparatedEnvSchema(
	z
		.string()
		.regex(URL_SCHEME_PATTERN, "must be a URL scheme such as starter")
		.refine((scheme: string): boolean => scheme !== "http" && scheme !== "https", "must be an app scheme, not http or https"),
);

/** Sign in with Apple's `.p8` key as PKCS#8 PEM; `\n` written in a one-line `.env` value becomes a line break. */
export const ApplePrivateKeyEnvSchema = z
	.string()
	.transform((value: string): string => value.replaceAll(String.raw`\n`, "\n").trim())
	.pipe(z.string().startsWith("-----BEGIN PRIVATE KEY-----", "must be the .p8 key's PEM (-----BEGIN PRIVATE KEY----- …)"));

/** `CORS_ORIGINS`: comma-separated absolute http(s) origins (at least one). */
export const CorsOriginsEnvSchema = commaSeparatedEnvSchema(HttpUrlEnvSchema);

/** `RATE_LIMIT_EXEMPT_CIDRS`: comma-separated IPv4/IPv6 CIDR blocks whose traffic is counted but never refused (ADR 071). */
export const RateLimitExemptCidrsEnvSchema = commaSeparatedEnvSchema(z.union([z.cidrv4(), z.cidrv6()]));

/** Who delivers push (ADR 070): `none` records `SUPPRESSED (provider-disabled)`, `mailpit` the local sink, `native` FCM + APNs. */
export const PushProviderSchema = z.enum(["none", "mailpit", "native"]);
export type PushProvider = z.output<typeof PushProviderSchema>;

/** Who delivers SMS (ADR 070): `none`, `mailpit` (the local sink) or `twilio`. */
export const SmsProviderSchema = z.enum(["none", "mailpit", "twilio"]);
export type SmsProvider = z.output<typeof SmsProviderSchema>;

/** `SMS_ALLOWED_COUNTRIES`: comma-separated country calling codes SMS may go to (defence against SMS pumping). */
export const SmsAllowedCountriesEnvSchema = commaSeparatedEnvSchema(z.string().regex(/^[1-9]\d{0,3}$/, "must be a country calling code such as 60"));

/** `BROADCAST_BLOCKED_LINK_DOMAINS`: domains a broadcast link may never point at (ADR 073). */
export const BroadcastBlockedDomainsEnvSchema = commaSeparatedEnvSchema(z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "must be a domain such as example.com"));

/** Levels pino accepts for Fastify's request logger (and Prisma's debug switch). */
export const LogLevelSchema = z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]);
export type LogLevel = z.output<typeof LogLevelSchema>;

/** Delivery mode of the email sender. */
export const EmailModeSchema = z.enum(["send", "log-only", "noop"]);
export type EmailMode = z.output<typeof EmailModeSchema>;

/**
 * Who delivers an email when `EMAIL_MODE=send`:
 * - `resend`  — the Resend API (every deployed environment: dev, staging, production);
 * - `mailpit` — a local Mailpit inbox (local development only; nothing leaves the machine).
 */
export const EmailProviderSchema = z.enum(["resend", "mailpit"]);
export type EmailProvider = z.output<typeof EmailProviderSchema>;

/**
 * When a password login must also pass the emailed one-time code:
 * - `new-device` — only from a device not verified in the last week (default);
 * - `always`     — on every login (ignores the trusted-device cache);
 * - `disabled`   — never. Rejected in production; exists so automated test
 *                  runs can log in without an inbox.
 */
export const LoginVerificationModeSchema = z.enum(["new-device", "always", "disabled"]);
export type LoginVerificationMode = z.output<typeof LoginVerificationModeSchema>;

/**
 * BullMQ key prefix (`BULLMQ_PREFIX`): every queue AND worker key lives under
 * `<prefix>:<queue>:…`. Separate prefixes on one Redis are fully isolated
 * (an e2e run never steals a running dev API's jobs). Redis-key safe: starts
 * with a letter or digit, then letters, digits, `:`, `_`, `-`; at most 64 chars.
 */
export const BullMqPrefixEnvSchema = z
	.string()
	.trim()
	.regex(/^[A-Za-z0-9][A-Za-z0-9:_-]{0,63}$/, "must be 1–64 characters: letters, digits, ':', '_' or '-' (starting with a letter or digit)");

/**
 * Redis namespace (`REDIS_NAMESPACE`): every raw Redis key and pub/sub channel
 * the API uses (authorization invalidation channel, user-session cache,
 * throttler, login verification, email rate limits) lives under
 * `<namespace>:…` (see platform/infrastructure/redis/redis-namespace.ts). Two APIs on
 * one Redis with different namespaces never read each other's keys or
 * messages. Same character rules as BULLMQ_PREFIX.
 */
export const RedisNamespaceEnvSchema = BullMqPrefixEnvSchema;

/** Backend for the authorization / user-session caches. `auto` = redis outside development when REDIS_URL is set. */

/** Object storage provider. */
export const StorageProviderSettingSchema = z.enum(["local", "s3", "firebase"]);
export type StorageProviderSetting = z.output<typeof StorageProviderSettingSchema>;

/**
 * Malware scanner uploaded files pass through before they become READY.
 * - `none` — no scanner is configured. Uploads still get every byte check
 *            (size, SHA-256, magic bytes) and then become READY with scan status
 *            NOT_SCANNED — recorded on the file, shown in the API, logged at boot.
 *            Never reported as CLEAN.
 * A real scanner (e.g. AWS GuardDuty Malware Protection, verdicts posted to
 * POST /files/processing-callback) is added as one more value + one adapter.
 * There is deliberately no default: an environment must choose explicitly.
 */
export const MalwareScannerSettingSchema = z.enum(["none"]);
export type MalwareScannerSetting = z.output<typeof MalwareScannerSettingSchema>;

const REDIS_PROTOCOL_PATTERN = /^rediss?$/;
const AMQP_PROTOCOL_PATTERN = /^amqps?$/;

/** `redis://` / `rediss://` connection URL. */
export const RedisUrlEnvSchema = z.url({ protocol: REDIS_PROTOCOL_PATTERN, error: "must be a redis:// or rediss:// URL" });

/** `amqp://` / `amqps://` connection URL. */
export const AmqpUrlEnvSchema = z.url({ protocol: AMQP_PROTOCOL_PATTERN, error: "must be an amqp:// or amqps:// URL" });

/** A non-empty identifier such as a bucket name or a service id. */
export const NonEmptyEnvStringSchema = z.string().trim().min(1, "must not be empty");

/** `owner/repository` — exactly one slash; each half is validated by the shared GitHub name schemas. */
const GITHUB_FULL_NAME_PATTERN = /^(?<owner>[^/]+)\/(?<repository>[^/]+)$/;

/**
 * Splits a GitHub full name (`octo-org/hello-world`) into its validated
 * halves, surrounding whitespace ignored; `null` when it is not one.
 */
export function toGithubRepositoryParams(fullName: string): GithubRepositoryParams | null {
	const groups = GITHUB_FULL_NAME_PATTERN.exec(fullName.trim())?.groups;
	const parsed = GithubRepositoryParamsSchema.safeParse({ owner: groups?.owner, repository: groups?.repository });
	return parsed.success ? parsed.data : null;
}

/** The repositories the GitHub integration may read (`GITHUB_REPOSITORIES`): a comma-separated list of `owner/repository`. */
export const GithubRepositoriesEnvSchema = commaSeparatedEnvSchema(
	z.string().refine((entry: string): boolean => toGithubRepositoryParams(entry) !== null, { error: "every entry must be owner/repository (a GitHub full name)" }),
);

/** A semantic version (`MOBILE_MIN_SUPPORTED_VERSION`), surrounding whitespace ignored — the same `AppVersionSchema` the `X-App-Version` header is parsed with. */
export const AppVersionEnvSchema = z.string().trim().pipe(AppVersionSchema);

/**
 * Bare host name of the CDN that serves public assets (`d123abc.cloudfront.net`
 * or a custom domain such as `cdn.example.com`). The API builds
 * `https://<host>/<key>` from it, so a scheme, port or path is rejected.
 */
export const CdnHostEnvSchema = z
	.string()
	.trim()
	.toLowerCase()
	.pipe(z.hostname({ error: "must be a bare host name such as d123abc.cloudfront.net (no https://, port or path)" }));

/** CloudFront distribution ids are upper-case alphanumerics (e.g. `E2QWRUHAPOMQZL`). */
const CLOUDFRONT_DISTRIBUTION_ID_PATTERN = /^[A-Z0-9]{10,20}$/;

/** Id of the CloudFront distribution in front of the public-origin bucket (stack output `CloudFrontDistributionId`). */
export const CloudFrontDistributionIdEnvSchema = z
	.string()
	.trim()
	.regex(CLOUDFRONT_DISTRIBUTION_ID_PATTERN, "must be a CloudFront distribution id such as E2QWRUHAPOMQZL (the CloudFrontDistributionId stack output)");
