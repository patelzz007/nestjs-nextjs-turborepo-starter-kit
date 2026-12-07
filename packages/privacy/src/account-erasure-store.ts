import type { ActorContext } from "@kit/core";

import type { AccountErasureStatus } from "./contracts/account-erasure";

/** An erasure request as stored (`AccountErasure`, this package's model fragment). */
export interface AccountErasureRecord {
	readonly id: string;
	readonly userId: string;
	readonly status: AccountErasureStatus;
	readonly requestedByUserId: string;
	readonly reason: string | null;
	readonly requestedAt: number;
	readonly scheduledFor: number;
	readonly cancelledAt: number | null;
	readonly cancelledByUserId: string | null;
	readonly completedAt: number | null;
}

/** A request to record. */
export type NewAccountErasure = Pick<AccountErasureRecord, "id" | "userId" | "requestedByUserId" | "reason" | "requestedAt" | "scheduledFor">;

/**
 * The erasure requests. The product implements it over its database: reads of one's own request run under the
 * person's row-level security context, every write under a privacy system operation.
 */
export interface AccountErasureStore<TOperation extends string = string> {
	/** The person's own open request, or else their most recent one, read as the person. */
	latestOwn(person: ActorContext<TOperation>, userId: string): Promise<AccountErasureRecord | null>;
	/** The open request for `userId`, or else their most recent one, read as a system operation (support's view). */
	latestOf(actor: ActorContext<TOperation>, userId: string): Promise<AccountErasureRecord | null>;
	/** The open (PENDING) request for `userId`, read as a system operation. */
	findOpen(actor: ActorContext<TOperation>, userId: string): Promise<AccountErasureRecord | null>;
	create(actor: ActorContext<TOperation>, request: NewAccountErasure): Promise<AccountErasureRecord>;
	cancel(actor: ActorContext<TOperation>, id: string, cancelledByUserId: string, at: number): Promise<AccountErasureRecord>;
	/** PENDING requests whose grace period has ended, oldest first. */
	due(actor: ActorContext<TOperation>, now: number, limit: number): Promise<readonly AccountErasureRecord[]>;
	/** Masks the person in every kept audit and security record; returns the rows changed. */
	maskInKeptRecords(actor: ActorContext<TOperation>, userId: string, email: string): Promise<number>;
	complete(actor: ActorContext<TOperation>, id: string, at: number): Promise<AccountErasureRecord>;
}
