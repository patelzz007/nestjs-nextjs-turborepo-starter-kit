import type { Reflector } from "@nestjs/core";
import { ThrottlerGuard, type ThrottlerModuleOptions, type ThrottlerRequest, type ThrottlerStorage } from "@nestjs/throttler";
import { z } from "zod";

import { RateLimitError } from "@kit/core";

import type { RateLimitRefusal } from "../refusal-log";
import type { RateLimitSubjectKind } from "../rate-limiter.port";

/** The IETF `RateLimit` header fields (draft-ietf-httpapi-ratelimit-headers). */
export const RATE_LIMIT_POLICY_HEADER = "RateLimit-Policy";
export const RATE_LIMIT_HEADER = "RateLimit";

const MS_PER_SECOND = 1_000;

/**
 * A throttler's name. `ThrottlerGuard.onModuleInit` names every throttler (an unnamed one becomes `default`) before
 * any request is counted, so a missing name is a broken guard, never a request to wave through.
 */
const ThrottlerNameSchema = z.string();

/** The policy nearest its limit so far on one request: its headers are the ones sent. */
interface HeaderChoice {
	readonly usedShare: number;
}

/**
 * What the throttler guards need from the product: who is exempt, where refusals go, who counts as authenticated, and
 * how its throttlers are named.
 *
 * **Design:** DIP — the guard depends on these operations, never on the product's exemption list, logger or request
 * augmentation; ISP — only what the guard calls.
 */
export interface PolicyThrottlerPorts {
	/** Why this request is exempt from refusal (counted, never refused), or null when it is not. */
	exemptionFor(request: object): Promise<string | null>;
	/** Records one refusal (the masked refusal stream). */
	recordRefusal(refusal: RateLimitRefusal): Promise<void>;
	/** Whether the request carries an authenticated user or API key: only they receive the `RateLimit` headers. */
	isAuthenticated(request: object): boolean;
	/** The policy name a throttler reports under (headers, refusals). */
	policyNameOf(throttlerName: string): string;
	/** Whether a throttler is a security throttler whose blocks grow (a block longer than its window is a penalty). */
	isSecurityThrottler(throttlerName: string): boolean;
	/** What a throttler's tracker buckets by, for the refusal record. */
	subjectKindOf(throttlerName: string): RateLimitSubjectKind;
}

/**
 * The shared counting of NestJS throttler guards over a product's policies (the "one rate limiter for every limit"
 * design):
 *
 * - Exempt traffic is counted but never refused.
 * - A refusal is recorded and answered with the one `RateLimitError` envelope and `Retry-After` in seconds.
 * - Only an authenticated user or API key receives the `RateLimit-Policy` / `RateLimit` headers, for the policy nearest
 *   its limit; an unauthenticated caller learns nothing about attempts left.
 * - Each concrete guard keeps a subset of the throttlers ({@link keeps}), so one runs before authentication (per IP)
 *   and one after (per principal).
 *
 * **How to use:** subclass it per position in the guard order, implement `keeps(name)`, and pass Nest's throttler
 * options and storage, the reflector and the product's ports to `super`.
 * **Where to use:** the product's throttling module (its guards are `APP_GUARD`s).
 * **Design:** Template method — counting, refusing and headers are fixed here, the throttler subset is the subclass's
 * (OCP); Inheritance over `@nestjs/throttler`'s `ThrottlerGuard`, so Nest's storage and options keep working (LSP).
 */
export abstract class PolicyThrottlerGuard extends ThrottlerGuard {
	private readonly _headerChoices: WeakMap<object, HeaderChoice> = new WeakMap<object, HeaderChoice>();

	/**
	 * Binds the guard to Nest's throttler options and storage, the reflector, and the product's ports.
	 *
	 * **How to use:** `super(options, storage, reflector, ports)` from a subclass whose constructor Nest injects.
	 * **Where to use:** concrete guard subclasses.
	 * **Design:** DIP — every collaborator is injected.
	 */
	public constructor(
		options: ThrottlerModuleOptions,
		storage: ThrottlerStorage,
		reflector: Reflector,
		private readonly _ports: PolicyThrottlerPorts,
	) {
		super(options, storage, reflector);
	}

	/**
	 * Names every throttler (Nest's own step), then keeps only this guard's subset.
	 *
	 * **How to use:** called by Nest once at boot.
	 * **Where to use:** Nest's lifecycle only.
	 * **Design:** Template method — the filter is {@link keeps}.
	 */
	public override async onModuleInit(): Promise<void> {
		await super.onModuleInit();
		this.throttlers = this.throttlers.filter((throttler): boolean => this.keeps(ThrottlerNameSchema.parse(throttler.name)));
	}

	/**
	 * Whether this guard runs the named throttler.
	 *
	 * **How to use:** `return name === "preAuth";` (before authentication) or `return name !== "preAuth";` (after).
	 * **Where to use:** each concrete guard.
	 * **Design:** Template-method hook (OCP).
	 */
	protected abstract keeps(throttlerName: string): boolean;

	/**
	 * Counts one request on one throttler: refuses a blocked, non-exempt request with `RateLimitError` (after recording
	 * it), sends the `RateLimit` headers to an authenticated caller, and lets everything else through.
	 *
	 * **How to use:** called by `ThrottlerGuard.canActivate` for each kept throttler.
	 * **Where to use:** Nest's guard pipeline only.
	 * **Design:** SRP — one count's outcome; the storage is Nest's, the policy values the product's.
	 */
	protected override async handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
		const { context, limit, ttl, throttler, blockDuration, getTracker, generateKey } = requestProps;
		const { req, res } = this.getRequestResponse(context);
		const throttlerName: string = ThrottlerNameSchema.parse(throttler.name);
		const tracker = await getTracker(req, context);
		const key = generateKey(context, tracker, throttlerName);
		const record = await this.storageService.increment(key, ttl, limit, blockDuration, throttlerName);
		if (record.isBlocked) {
			if ((await this._ports.exemptionFor(req)) !== null) {
				// Counted above, so an operator still sees it; never refused, and not a refusal to log.
				return true;
			}
			await this._ports.recordRefusal({
				policyName: this._ports.policyNameOf(throttlerName),
				subject: { kind: this._ports.subjectKindOf(throttlerName), id: tracker },
				penalized: this._ports.isSecurityThrottler(throttlerName) && record.timeToBlockExpire * MS_PER_SECOND > ttl,
			});
			const message = await this.getErrorMessage(context, { ...record, ttl, limit, key, tracker });
			throw new RateLimitError({ message, details: { retryAfterSeconds: record.timeToBlockExpire } });
		}
		if (this._ports.isAuthenticated(req)) {
			this.sendRateLimitHeaders(req, res, this._ports.policyNameOf(throttlerName), limit, ttl, record.totalHits, record.timeToExpire);
		}
		return true;
	}

	/**
	 * Sends the `RateLimit-Policy` and `RateLimit` headers for this policy, unless another policy on the same request is
	 * nearer its limit (the caller sees the one that will refuse first).
	 *
	 * **Design:** SRP — header choice and format; the per-request choice is kept in a `WeakMap` (no leak).
	 */
	private sendRateLimitHeaders(request: object, response: object, name: string, limit: number, ttlMs: number, used: number, resetSeconds: number): void {
		const usedShare = used / limit;
		const previous = this._headerChoices.get(request);
		if (previous !== undefined && previous.usedShare > usedShare) {
			return;
		}
		this._headerChoices.set(request, { usedShare });
		this.setResponseHeader(response, RATE_LIMIT_POLICY_HEADER, `"${name}";q=${String(limit)};w=${String(Math.ceil(ttlMs / MS_PER_SECOND))}`);
		this.setResponseHeader(response, RATE_LIMIT_HEADER, `"${name}";r=${String(Math.max(0, limit - used))};t=${String(resetSeconds)}`);
	}
}
