// ============================================
// tenant-job-signature.ts — signed tenant job contexts
// ============================================
// A queue worker trusts the tenant a job claims only when the context's HMAC verifies and it has not expired. There is
// NO default secret: without one, signing throws and verifying rejects everything (fail closed).
//
// Design: pure functions over an immutable context (Value Object); the HMAC covers the fields in one fixed order
// (`signedPayload`), and verification compares in constant time.

import { createHmac, timingSafeEqual } from "node:crypto";

/** A job's claim to run for one tenant, with its HMAC-SHA256 signature (hex). */
export interface TenantJobContext {
	/** The tenant the job runs for. */
	readonly tenantId: string;
	/** Who caused the job, when a person did. */
	readonly initiatingActorId: string | null;
	/** What the job is for (shown in the error when it does not verify). */
	readonly purpose: string;
	/** The correlation id the job's logs carry. */
	readonly correlationId: string;
	/** When it was signed (epoch ms). */
	readonly issuedAt: number;
	/** After this instant (epoch ms) it no longer verifies. */
	readonly expiresAt: number;
	/** HMAC-SHA256 of the other fields (hex). */
	readonly signature: string;
}

/**
 * Thrown when a tenant job context must be signed but no signing secret is configured.
 *
 * **How to use:** let it fail the enqueue — a job without a verifiable tenant must not be queued.
 * **Where to use:** raised by {@link signTenantJobContext}.
 * **Design:** Typed error naming the missing setting.
 */
export class TenantJobSigningNotConfiguredError extends Error {
	/**
	 * Names the missing setting.
	 *
	 * **How to use:** raised by `signTenantJobContext`; not constructed by callers.
	 * **Where to use:** inside this module.
	 * **Design:** Value-carrying error.
	 */
	public constructor(secretName: string) {
		super(`${secretName} is not configured — tenant job contexts cannot be signed.`);
		this.name = "TenantJobSigningNotConfiguredError";
	}
}

/**
 * Thrown when a job's tenant context does not verify (forged, altered or expired): the job must not run for any tenant.
 *
 * **How to use:** `if (!verifyTenantJobContext(key, context, now)) throw new UnverifiedTenantJobError(context.purpose)`.
 * **Where to use:** a worker's guard before tenant-scoped work.
 * **Design:** Typed error naming the job's purpose.
 */
export class UnverifiedTenantJobError extends Error {
	/**
	 * Names the job's purpose.
	 *
	 * **How to use:** `new UnverifiedTenantJobError(context.purpose)`.
	 * **Where to use:** a worker's guard.
	 * **Design:** Value-carrying error.
	 */
	public constructor(purpose: string) {
		super(`The tenant job context for "${purpose}" does not verify; the job was not run.`);
		this.name = "UnverifiedTenantJobError";
	}
}

/** The signing key, or `null` when none is configured, and the setting's name for the error. */
export interface TenantJobSigningKey {
	/** The HMAC secret, or `null` (fail closed). */
	readonly secret: string | null;
	/** The setting's name, for the "not configured" error. */
	readonly secretName: string;
}

/**
 * The signed fields, in one fixed order: the payload the HMAC covers.
 *
 * **Design:** Canonical serialisation (a reordered object can never verify differently).
 */
function signedPayload(context: Omit<TenantJobContext, "signature">): string {
	return JSON.stringify({
		tenantId: context.tenantId,
		initiatingActorId: context.initiatingActorId,
		purpose: context.purpose,
		correlationId: context.correlationId,
		issuedAt: context.issuedAt,
		expiresAt: context.expiresAt,
	});
}

/**
 * The context with its signature; throws {@link TenantJobSigningNotConfiguredError} without a secret.
 *
 * **How to use:** `const job = signTenantJobContext(key, { tenantId, initiatingActorId, purpose, correlationId, issuedAt, expiresAt })`.
 * **Where to use:** when enqueueing tenant-scoped work.
 * **Design:** Pure function (HMAC-SHA256).
 */
export function signTenantJobContext(key: TenantJobSigningKey, context: Omit<TenantJobContext, "signature">): TenantJobContext {
	if (key.secret === null) {
		throw new TenantJobSigningNotConfiguredError(key.secretName);
	}
	return { ...context, signature: createHmac("sha256", key.secret).update(signedPayload(context)).digest("hex") };
}

/**
 * Whether the context is unexpired at `nowMs` and its signature verifies (constant-time comparison). Always `false`
 * without a secret.
 *
 * **How to use:** `verifyTenantJobContext(key, job.data.context, Date.now())` before any tenant-scoped work.
 * **Where to use:** a queue worker.
 * **Design:** Pure predicate, fail closed.
 */
export function verifyTenantJobContext(key: TenantJobSigningKey, context: TenantJobContext, nowMs: number): boolean {
	if (key.secret === null || context.expiresAt < nowMs) {
		return false;
	}
	const { signature: expected } = signTenantJobContext(key, context);
	const given = Buffer.from(context.signature);
	const wanted = Buffer.from(expected);
	return given.length === wanted.length && timingSafeEqual(given, wanted);
}
