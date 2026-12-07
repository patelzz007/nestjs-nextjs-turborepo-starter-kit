import { z } from "zod";

import type { EpochMs } from "@kit/core/contracts";

/** Milliseconds per minute: converts the requested grant duration to an epoch-ms expiry. */
const MS_PER_MINUTE = 60_000;

/** `SupportAccessGrant.ticketRef` column width. */
export const SUPPORT_TICKET_REF_MAX_LENGTH = 120;

/** The moves a support grant makes. */
export type SupportGrantEvent = "approve" | "expire" | "revoke";

/** One persisted support grant. */
export interface SupportAccessGrantState<TStatus extends string, TMode extends string> {
	readonly id: string;
	readonly tenantId: string;
	readonly supportUserId: string;
	readonly mode: TMode;
	readonly status: TStatus;
	readonly reason: string;
	readonly ticketRef: string | null;
	readonly tenantApprovedById: string | null;
	readonly expiresAt: number;
	readonly revokedAt: number | null;
	readonly createdAt: number;
}

/** A grant as requested. */
export interface NewSupportAccessGrant<TMode extends string> {
	readonly id: string;
	readonly tenantId: string;
	readonly supportUserId: string;
	readonly mode: TMode;
	readonly reason: string;
	readonly ticketRef: string | null;
	readonly durationMinutes: number;
}

/**
 * The product's grant vocabulary, lifecycle and refusals.
 *
 * **Design:** Port (DIP) — the status machine is the product's shared table, read through `can` / `targetOf`.
 */
export interface SupportGrantModel<TStatus extends string, TMode extends string> {
	readonly statusSchema: z.ZodType<TStatus>;
	readonly modeSchema: z.ZodType<TMode>;
	/** The status a requested grant starts in (waiting for the tenant's approval). */
	readonly requestedStatus: TStatus;
	/** Whether a move is allowed from a status. */
	can(event: SupportGrantEvent, status: TStatus): boolean;
	/** The status a move leads to. */
	targetOf(event: SupportGrantEvent): TStatus;
	/** An approval of a grant that is decided, revoked, expired or self-requested. */
	notPending(): Error;
	/** A revoke of a terminal grant. */
	notRevocable(): Error;
	corruptState(grantId: string): Error;
}

/**
 * The state schema for a product's grant vocabulary.
 *
 * **Design:** Schema factory (SRP).
 */
function grantStateSchema<TStatus extends string, TMode extends string>(model: SupportGrantModel<TStatus, TMode>): z.ZodType<SupportAccessGrantState<TStatus, TMode>> {
	return z.object({
		id: z.string().min(1),
		tenantId: z.string().min(1),
		supportUserId: z.string().min(1),
		mode: model.modeSchema,
		status: model.statusSchema,
		reason: z.string().min(1),
		ticketRef: z.string().max(SUPPORT_TICKET_REF_MAX_LENGTH).nullable(),
		tenantApprovedById: z.string().min(1).nullable(),
		expiresAt: z.number().int().nonnegative(),
		revokedAt: z.number().int().nonnegative().nullable(),
		createdAt: z.number().int().nonnegative(),
	});
}

/**
 * Just-in-time support access to one tenant: a support user requests a grant; an owner of the grant's tenant (never the
 * requester) approves it; it is revoked, or expires once its time runs out. Every move is checked against the status
 * the grant was loaded with (the repository compares and sets it), so a revoked or expired grant can never be revived.
 *
 * **How to use:** the product subclasses it with a private constructor passing its {@link SupportGrantModel}, and
 * static `request` / `rehydrate` built on {@link requestedState} / {@link validState}.
 * **Where to use:** the product's support-access commands and repository.
 * **Design:** Aggregate root (Encapsulation) over a state machine port (DIP).
 */
export class SupportAccessGrantAggregate<TStatus extends string, TMode extends string> {
	private readonly _loadedStatus: TStatus;

	/**
	 * Holds the state, the status it was loaded with, and the product's model.
	 *
	 * **How to use:** `super(state, model)` from the product's subclass.
	 * **Where to use:** the subclass's factories only.
	 * **Design:** Protected constructor (Encapsulation).
	 */
	protected constructor(
		private _state: SupportAccessGrantState<TStatus, TMode>,
		private readonly _model: SupportGrantModel<TStatus, TMode>,
	) {
		this._loadedStatus = _state.status;
	}

	/**
	 * The state of a newly requested grant, expiring `durationMinutes` from `now`.
	 *
	 * **How to use:** in the subclass's `request`.
	 * **Where to use:** the subclass only.
	 * **Design:** Factory helper (SRP).
	 */
	protected static requestedState<TStatus extends string, TMode extends string>(
		grant: NewSupportAccessGrant<TMode>,
		model: SupportGrantModel<TStatus, TMode>,
		now: EpochMs,
	): SupportAccessGrantState<TStatus, TMode> {
		return grantStateSchema(model).parse({
			id: grant.id,
			tenantId: grant.tenantId,
			supportUserId: grant.supportUserId,
			mode: grant.mode,
			status: model.requestedStatus,
			reason: grant.reason,
			ticketRef: grant.ticketRef,
			tenantApprovedById: null,
			expiresAt: now + grant.durationMinutes * MS_PER_MINUTE,
			revokedAt: null,
			createdAt: now,
		});
	}

	/**
	 * A stored row, validated; a row that breaks an invariant is refused with `model.corruptState`.
	 *
	 * **How to use:** in the subclass's `rehydrate`.
	 * **Where to use:** the subclass only.
	 * **Design:** Factory helper (SRP).
	 */
	protected static validState<TStatus extends string, TMode extends string>(
		state: SupportAccessGrantState<TStatus, TMode>,
		model: SupportGrantModel<TStatus, TMode>,
	): SupportAccessGrantState<TStatus, TMode> {
		const parsed = grantStateSchema(model).safeParse(state);
		if (!parsed.success) {
			throw model.corruptState(state.id);
		}
		return parsed.data;
	}

	/**
	 * The grant's id.
	 *
	 * **How to use:** `grant.id`.
	 * **Where to use:** anywhere.
	 * **Design:** Read-only accessor.
	 */
	public get id(): string {
		return this._state.id;
	}

	/**
	 * The grant's tenant — always read from the grant record, never from the request.
	 *
	 * **How to use:** `grant.tenantId`.
	 * **Where to use:** approval checks.
	 * **Design:** Read-only accessor.
	 */
	public get tenantId(): string {
		return this._state.tenantId;
	}

	/**
	 * The status the grant was loaded with; the repository compares it (compare-and-set).
	 *
	 * **How to use:** `grant.concurrencyToken`.
	 * **Where to use:** the repository's save.
	 * **Design:** Optimistic concurrency token.
	 */
	public get concurrencyToken(): TStatus {
		return this._loadedStatus;
	}

	/**
	 * A copy of the current state.
	 *
	 * **How to use:** `grant.snapshot()`.
	 * **Where to use:** mappers and responses.
	 * **Design:** Defensive copy (Encapsulation).
	 */
	public snapshot(): SupportAccessGrantState<TStatus, TMode> {
		return { ...this._state };
	}

	/**
	 * An owner approves a pending, unexpired grant someone else requested; anything else is refused.
	 *
	 * **How to use:** `grant.approve(ownerId, now)`.
	 * **Where to use:** the approve command.
	 * **Design:** State transition through the lifecycle port.
	 */
	public approve(approverUserId: string, now: EpochMs): void {
		if (!this._model.can("approve", this._state.status) || this._state.expiresAt <= now || this._state.supportUserId === approverUserId) {
			throw this._model.notPending();
		}
		this._state = { ...this._state, status: this._model.targetOf("approve"), tenantApprovedById: approverUserId };
	}

	/**
	 * Marks a grant whose time ran out as expired. Enforcement never waits for it (a grant past `expiresAt` already
	 * verifies as nothing); it makes the end durable. Returns `false` (no change) for a terminal grant or one that has
	 * not expired yet.
	 *
	 * **How to use:** `if (grant.expire(now)) await repository.save(grant)`.
	 * **Where to use:** the expiry job.
	 * **Design:** State transition.
	 */
	public expire(now: EpochMs): boolean {
		if (!this._model.can("expire", this._state.status) || this._state.expiresAt > now) {
			return false;
		}
		this._state = { ...this._state, status: this._model.targetOf("expire") };
		return true;
	}

	/**
	 * Revokes a live or pending grant; a terminal grant is never revived or re-revoked.
	 *
	 * **How to use:** `grant.revoke(now)`.
	 * **Where to use:** the revoke command.
	 * **Design:** State transition.
	 */
	public revoke(now: EpochMs): void {
		if (!this._model.can("revoke", this._state.status)) {
			throw this._model.notRevocable();
		}
		this._state = { ...this._state, status: this._model.targetOf("revoke"), revokedAt: now };
	}
}
