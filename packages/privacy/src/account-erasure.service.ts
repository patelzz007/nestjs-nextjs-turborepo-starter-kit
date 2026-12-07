import { type ActorContext, type Clock, AuthenticationError, AuthorizationError, ConflictError, NotFoundError } from "@kit/core";
import { CaughtValueSchema, caughtValueMessage, epochMs } from "@kit/core/contracts";
import type { PersonalDataErasureRegistry } from "@kit/personal-data";

import type { AccountErasureRecord, AccountErasureStore } from "./account-erasure-store";
import { ACCOUNT_ERASURE_GRACE_DAYS, type AccountErasureResponse } from "./contracts/account-erasure";

const MS_PER_DAY = 86_400_000;
/** The grace period between asking and the erasure being carried out. */
export const ACCOUNT_ERASURE_GRACE_MS = ACCOUNT_ERASURE_GRACE_DAYS * MS_PER_DAY;
/** How many due erasures one run carries out. */
export const ERASURES_PER_RUN = 25;

/** Who an eraser erases: the account, the address it is masked by, and the actor the run acts as. */
export interface AccountErasureSubject<TOperation extends string = string> {
	readonly userId: string;
	readonly email: string;
	readonly actor: ActorContext<TOperation>;
}

/** What the module that owns accounts does for erasure, provided to the registry as its account gateway. */
export interface AccountErasureGateway<TOperation extends string = string> {
	/** The account's address, or null once it is the tombstone (or never existed). */
	emailOf(userId: string): Promise<string | null>;
	/** Whether `password` is the account's password (the person confirms their own erasure with it). */
	confirmPassword(userId: string, password: string): Promise<boolean>;
	/** Ends every session of the account. */
	endSessions(userId: string, actor: ActorContext<TOperation>): Promise<void>;
	/** Turns the account into the tombstone: no personal value left, never able to sign in again. */
	tombstone(userId: string, at: number, actor: ActorContext<TOperation>): Promise<void>;
}

/** The line a failed erasure logs. */
export interface ErasureFailureLogFields {
	readonly event: "privacy.erasure.failed";
	readonly erasureId: string;
	readonly message: string;
}

/** Where a failed erasure is reported (a NestJS `Logger` fits). */
export interface ErasureFailureLog {
	error(fields: ErasureFailureLogFields): void;
}

export interface AccountErasureServiceDependencies<TOperation extends string = string> {
	readonly store: AccountErasureStore<TOperation>;
	readonly registry: Pick<PersonalDataErasureRegistry<AccountErasureSubject<TOperation>, AccountErasureGateway<TOperation>>, "accountGateway" | "blockers" | "erasers">;
	readonly clock: Clock;
	readonly ids: { next(): string };
	readonly log: ErasureFailureLog;
}

/** The outcome of one run of due erasures. */
export interface ErasureRun {
	readonly completed: number;
	readonly failed: number;
	readonly blocked: number;
}

/**
 * An erasure request as the API returns it.
 *
 * **How to use:** `return toAccountErasureResponse(record)`.
 * **Where to use:** any read of an erasure request.
 * **Design:** pure mapping (domain record → response contract).
 */
export function toAccountErasureResponse(record: AccountErasureRecord): AccountErasureResponse {
	return {
		id: record.id,
		userId: record.userId,
		status: record.status,
		requestedBy: record.requestedByUserId === record.userId ? "self" : "support",
		reason: record.reason,
		requestedAt: epochMs(record.requestedAt),
		scheduledFor: epochMs(record.scheduledFor),
		cancelledAt: record.cancelledAt === null ? null : epochMs(record.cancelledAt),
		completedAt: record.completedAt === null ? null : epochMs(record.completedAt),
	};
}

/**
 * Account erasure. Asking: by the person (password) or by support (reason; the product's route checks who may),
 * refused while anything blocks it, then every session ends and the grace period starts. Carrying out: mask the
 * person in kept records, let every module erase its own rows, make the account the tombstone, then mark the
 * request completed. Every step is idempotent, so a rerun after a crash finishes.
 *
 * **How to use:** `new AccountErasureService({ store, registry, clock, ids, log })`; routes call `requestOwn`,
 * `cancelOwn`, `statusOf` …; the daily job calls `completeDue`.
 * **Where to use:** the privacy feature's application layer.
 * **Design:** Application Service over ports (Dependency Inversion: store, registry, clock, ids and log are
 * injected); the module plug-ins come from {@link PersonalDataErasureRegistry} (Open/Closed).
 */
export class AccountErasureService<TOperation extends string = string> {
	private readonly _deps: AccountErasureServiceDependencies<TOperation>;

	/**
	 * Binds the service to its ports.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(deps: AccountErasureServiceDependencies<TOperation>) {
		this._deps = deps;
	}

	/**
	 * The signed-in person's latest request, or null.
	 *
	 * **How to use:** `GET /me/erasure`.
	 * **Where to use:** the person's own security settings.
	 * **Design:** query method (actor must be a person).
	 */
	public async ownStatus(actor: ActorContext<TOperation>): Promise<AccountErasureResponse | null> {
		const userId = await this.requirePerson(actor);
		const record = await this._deps.store.latestOwn(actor, userId);
		return record === null ? null : toAccountErasureResponse(record);
	}

	/**
	 * Support's view of an account's request.
	 *
	 * **How to use:** `GET /admin/users/:id/erasure` (the route authorizes support).
	 * **Where to use:** support tooling.
	 * **Design:** query method.
	 */
	public async statusOf(actor: ActorContext<TOperation>, userId: string): Promise<AccountErasureResponse | null> {
		await this.requirePerson(actor);
		const record = await this._deps.store.latestOf(actor, userId);
		return record === null ? null : toAccountErasureResponse(record);
	}

	/**
	 * The person asks to erase their own account, confirming with their password.
	 *
	 * **How to use:** `POST /me/erasure` with the password.
	 * **Where to use:** the person's own security settings.
	 * **Design:** command method (re-authentication before an irreversible step).
	 */
	public async requestOwn(actor: ActorContext<TOperation>, password: string): Promise<AccountErasureResponse> {
		const userId = await this.requirePerson(actor);
		if (!(await this._deps.registry.accountGateway().confirmPassword(userId, password))) {
			throw new AuthenticationError({ message: "That password isn't right." });
		}
		return this.request(actor, userId, userId, null);
	}

	/**
	 * Support asks to erase someone else's account, with a reason (never their own this way).
	 *
	 * **How to use:** `POST /admin/users/:id/erasure` with a reason.
	 * **Where to use:** support tooling (the route authorizes support).
	 * **Design:** command method.
	 */
	public async requestBySupport(actor: ActorContext<TOperation>, userId: string, reason: string): Promise<AccountErasureResponse> {
		const supportUserId = await this.requirePerson(actor);
		if (supportUserId === userId) {
			throw new AuthorizationError({ message: "Erase your own account from your own security settings." });
		}
		return this.request(actor, userId, supportUserId, reason);
	}

	/**
	 * The person cancels their own open request during the grace period.
	 *
	 * **How to use:** `DELETE /me/erasure`.
	 * **Where to use:** the person's own security settings.
	 * **Design:** command method.
	 */
	public async cancelOwn(actor: ActorContext<TOperation>): Promise<AccountErasureResponse> {
		const userId = await this.requirePerson(actor);
		return this.cancel(actor, userId, userId);
	}

	/**
	 * Support cancels an account's open request.
	 *
	 * **How to use:** `DELETE /admin/users/:id/erasure`.
	 * **Where to use:** support tooling.
	 * **Design:** command method.
	 */
	public async cancelBySupport(actor: ActorContext<TOperation>, userId: string): Promise<AccountErasureResponse> {
		return this.cancel(actor, userId, await this.requirePerson(actor));
	}

	/**
	 * Carries out erasures whose grace period has ended (the daily job).
	 *
	 * **How to use:** `await service.completeDue(systemActor)` from a scheduled job.
	 * **Where to use:** the daily erasure cron only.
	 * **Design:** batch command; each request isolated (one failure is logged, the rest continue); idempotent steps.
	 */
	public async completeDue(actor: ActorContext<TOperation>): Promise<ErasureRun> {
		const now = this._deps.clock.now();
		const due = await this._deps.store.due(actor, now, ERASURES_PER_RUN);
		let completed = 0;
		let failed = 0;
		let blocked = 0;
		for (const request of due) {
			try {
				const email = await this._deps.registry.accountGateway().emailOf(request.userId);
				if (email === null) {
					// Already a tombstone (a crash after the last step): only the bookkeeping is left.
					await this._deps.store.complete(actor, request.id, this._deps.clock.now());
					completed += 1;
					continue;
				}
				if ((await this.blockersFor(request.userId, email)).length > 0) {
					// Something new blocks it (for example ownership of a tenant after the request); it waits.
					blocked += 1;
					continue;
				}
				await this._deps.store.maskInKeptRecords(actor, request.userId, email);
				for (const eraser of this._deps.registry.erasers()) {
					await eraser.erase({ userId: request.userId, email, actor });
				}
				await this._deps.registry.accountGateway().tombstone(request.userId, this._deps.clock.now(), actor);
				await this._deps.store.complete(actor, request.id, this._deps.clock.now());
				completed += 1;
			} catch (error) {
				failed += 1;
				this._deps.log.error({ event: "privacy.erasure.failed", erasureId: request.id, message: caughtValueMessage(CaughtValueSchema.safeParse(error).data) });
			}
		}
		return { completed, failed, blocked };
	}

	/**
	 * Opens a request (or returns the open one), refusing while blocked, then ends every session.
	 *
	 * **Design:** the shared step of both request paths (DRY).
	 */
	private async request(actor: ActorContext<TOperation>, userId: string, requestedByUserId: string, reason: string | null): Promise<AccountErasureResponse> {
		const open = await this._deps.store.findOpen(actor, userId);
		if (open !== null) {
			return toAccountErasureResponse(open);
		}
		const email = await this._deps.registry.accountGateway().emailOf(userId);
		if (email === null) {
			throw new NotFoundError({ message: "There is no account to erase." });
		}
		const blockers = await this.blockersFor(userId, email);
		if (blockers.length > 0) {
			throw new ConflictError({ message: "This account can't be erased yet.", details: { reason: "ACCOUNT_ERASURE_BLOCKED", blockers: [...blockers] } });
		}
		const now = this._deps.clock.now();
		const record = await this._deps.store.create(actor, {
			id: this._deps.ids.next(),
			userId,
			requestedByUserId,
			reason,
			requestedAt: now,
			scheduledFor: now + ACCOUNT_ERASURE_GRACE_MS,
		});
		await this._deps.registry.accountGateway().endSessions(userId, actor);
		return toAccountErasureResponse(record);
	}

	/**
	 * Cancels the open request, or 404.
	 *
	 * **Design:** the shared step of both cancel paths (DRY).
	 */
	private async cancel(actor: ActorContext<TOperation>, userId: string, cancelledByUserId: string): Promise<AccountErasureResponse> {
		const open = await this._deps.store.findOpen(actor, userId);
		if (open === null) {
			throw new NotFoundError({ message: "There is no erasure to cancel." });
		}
		return toAccountErasureResponse(await this._deps.store.cancel(actor, open.id, cancelledByUserId, this._deps.clock.now()));
	}

	/**
	 * Every registered blocker's reasons for this account.
	 *
	 * **Design:** fan-out over the registry's plug-ins.
	 */
	private async blockersFor(userId: string, email: string): Promise<readonly string[]> {
		const found: string[] = [];
		for (const blocker of this._deps.registry.blockers()) {
			found.push(...(await blocker.blockers(userId, email)));
		}
		return found;
	}

	/**
	 * The signed-in person (never while impersonating); anyone else is a rejection.
	 *
	 * **Design:** authorization guard shared by every method.
	 */
	private requirePerson(actor: ActorContext<TOperation>): Promise<string> {
		if (actor.kind !== "user" || actor.impersonatorUserId !== null) {
			return Promise.reject(new AuthorizationError({ message: "Only a signed-in person can do this (never while impersonating)." }));
		}
		return Promise.resolve(actor.userId);
	}
}
