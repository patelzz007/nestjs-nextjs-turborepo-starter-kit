// ============================================
// nest/throttler-policies.ts - what each @nestjs/throttler throttler counts as
// ============================================
// A product names its throttlers (`preAuth`, `default`, …); each one counts under a policy name (the Redis keys, the
// refusal log, the `RateLimit-Policy` header), tracks a subject (the address or the principal), and is either a
// security throttler (fails closed when the store is down, carries the growing penalty) or not (fails open).
//
// Design: Value Object — an immutable table with three questions; SRP — the mapping only; OCP — a product's
// throttlers are data, not code in the kit.

import type { RateLimitSubjectKind } from "../rate-limiter.port";

/** What one throttler counts as. */
export interface ThrottlerPolicy {
	/** The policy name it counts under (`SCREAMING_SNAKE`, like every other limit). */
	readonly policyName: string;
	/** What its tracker counts: the client address or the authenticated principal. */
	readonly subjectKind: RateLimitSubjectKind;
	/** A security throttler fails closed and carries the penalty; the others fail open without one. */
	readonly security: boolean;
}

/** DI token of the {@link ThrottlerPolicies} the throttler storage and guards read. */
export const THROTTLER_POLICIES = Symbol("THROTTLER_POLICIES");

/**
 * A product's throttlers and what each counts as. A throttler missing from the table counts under its own name, by
 * address, failing open.
 *
 * **How to use:** `export const THROTTLERS = new ThrottlerPolicies({ preAuth: { policyName: "PRE_AUTH", subjectKind:
 * "ip", security: true }, default: { policyName: "AUTHENTICATED_ROUTES", subjectKind: "principal", security: false } });`
 * then `THROTTLERS.policyNameOf("preAuth")`.
 * **Where to use:** once per product; given to `ThrottlerStorageModule.forPolicies` and to the throttler guards.
 * **Design:** Value Object (frozen copy of the table); SRP — answers three questions about a throttler name.
 */
export class ThrottlerPolicies {
	private readonly _table: ReadonlyMap<string, ThrottlerPolicy>;

	/**
	 * The policies of `table` (copied, so later edits to the caller's object change nothing).
	 *
	 * **How to use:** `new ThrottlerPolicies({ name: policy, … })`.
	 * **Where to use:** a product's throttling configuration, once.
	 * **Design:** Encapsulation — the table is private and immutable.
	 */
	public constructor(table: Readonly<Record<string, ThrottlerPolicy>>) {
		this._table = new Map(Object.entries(table));
	}

	/**
	 * The policy name `throttlerName` counts under; an unknown throttler keeps its own name.
	 *
	 * **How to use:** `ThrottlerModule.forRoot([{ name: THROTTLERS.policyNameOf("strict"), … }])`.
	 * **Where to use:** registering throttlers and naming them in headers and logs.
	 * **Design:** SRP — one lookup.
	 */
	public policyNameOf(throttlerName: string): string {
		return this._table.get(throttlerName)?.policyName ?? throttlerName;
	}

	/**
	 * What `throttlerName`'s tracker counts (`ip` for an unknown throttler).
	 *
	 * **How to use:** `subject: { kind: policies.subjectKindOf(name), id: key }`.
	 * **Where to use:** the throttler storage.
	 * **Design:** SRP — one lookup.
	 */
	public subjectKindOf(throttlerName: string): RateLimitSubjectKind {
		return this._table.get(throttlerName)?.subjectKind ?? "ip";
	}

	/**
	 * Whether `throttlerName` is a security throttler (fails closed, carries the penalty); `false` when unknown.
	 *
	 * **How to use:** `failMode: policies.isSecurity(name) ? "closed" : "open"`.
	 * **Where to use:** the throttler storage and the guards' refusal handling.
	 * **Design:** SRP — one lookup; fail-open default keeps an unknown throttler from locking everyone out.
	 */
	public isSecurity(throttlerName: string): boolean {
		return this._table.get(throttlerName)?.security ?? false;
	}
}
