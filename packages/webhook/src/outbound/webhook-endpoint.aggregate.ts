import { AggregateRoot } from "@kit/core";
import type { EpochMs } from "@kit/core/contracts";

import type { WebhookEndpointDisabledReason, WebhookEndpointStatus } from "../contracts/outbound";
import { WebhookEndpointNotFoundError } from "./webhooks.errors";
import { WebhookEndpointAutoDisabled, type WebhookEndpointEvent } from "./webhook.events";

/** Dead deliveries in a row after which an endpoint turns itself off: about a day of every attempt failing. */
export const WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD = 5;

/** The product's event catalogue, as far as an endpoint needs it. `TType` is a type an endpoint can subscribe to. */
export interface WebhookEventCatalogue<TType extends string> {
	/** An endpoint's subscribed types, checked (at least one, each once, every one subscribable); throws on a bad list. */
	subscribedTypes(types: readonly TType[]): readonly TType[];
	/** The type every active endpoint receives whatever it subscribed to (a test delivery). */
	readonly testType: string;
}

/** A signing secret as stored: encrypted, with the last characters that tell it apart. */
export interface SealedWebhookSecret {
	readonly ciphertext: string;
	readonly hint: string;
}

/** Everything the aggregate holds, as the repository reads and writes it. */
export interface WebhookEndpointState<TType extends string> {
	readonly id: string;
	readonly tenantId: string;
	readonly url: string;
	readonly description: string;
	readonly eventTypes: readonly TType[];
	readonly status: WebhookEndpointStatus;
	readonly disabledReason: WebhookEndpointDisabledReason | null;
	readonly disabledAt: EpochMs | null;
	readonly secret: SealedWebhookSecret;
	readonly previousSecretCiphertext: string | null;
	readonly previousSecretExpiresAt: EpochMs | null;
	readonly consecutiveFailures: number;
	readonly lastDeliveryAt: EpochMs | null;
	readonly createdByUserId: string;
	/** The version this state was read at (compare-and-set on save). */
	readonly version: number;
	readonly createdAt: EpochMs;
	readonly updatedAt: EpochMs;
	readonly isDeleted: boolean;
	readonly deletedAt: EpochMs | null;
}

export interface NewWebhookEndpoint<TType extends string> {
	readonly id: string;
	readonly tenantId: string;
	readonly url: string;
	readonly description: string;
	readonly eventTypes: readonly TType[];
	readonly secret: SealedWebhookSecret;
	readonly createdByUserId: string;
}

/** The fields a member may change; an absent field stays as it is. */
export interface WebhookEndpointDetails<TType extends string> {
	readonly url?: string;
	readonly description?: string;
	readonly eventTypes?: readonly TType[];
}

type MutableField<TType extends string> = Partial<Omit<WebhookEndpointState<TType>, "id" | "tenantId" | "createdByUserId" | "version" | "createdAt">>;

/**
 * An integrator's endpoint. Invariants: it receives at least one catalogue type, each once; a removed endpoint never
 * changes again; only an active endpoint receives deliveries; enabling it forgets past failures; and after
 * {@link WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD} dead deliveries in a row it turns itself off (recording
 * {@link WebhookEndpointAutoDisabled}). Every change marks it dirty, and the repository saves it as a compare-and-set
 * on the version it was read at.
 *
 * **How to use:** `const endpoint = WebhookEndpoint.register(input, now, catalogue)`; later
 * `WebhookEndpoint.restore(row, catalogue).disable(now)` and save it when `isChanged`.
 * **Where to use:** the webhook command handlers (create, edit, enable/disable, rotate, remove) and the delivery engine.
 * **Design:** DDD aggregate root (invariants enforced inside, state changed only through intention-revealing methods;
 * domain events recorded, not published); private constructor + named factories.
 */
export class WebhookEndpoint<TType extends string> extends AggregateRoot<WebhookEndpointEvent> {
	private _changed = false;
	private _state: WebhookEndpointState<TType>;
	private readonly _catalogue: WebhookEventCatalogue<TType>;

	/**
	 * Holds a state and the catalogue that validates its subscriptions.
	 *
	 * **Design:** private constructor (only {@link register} and {@link restore} create one).
	 */
	private constructor(state: WebhookEndpointState<TType>, catalogue: WebhookEventCatalogue<TType>) {
		super();
		this._state = state;
		this._catalogue = catalogue;
	}

	/**
	 * A new, active endpoint (dirty: it must be saved), with its subscriptions checked.
	 *
	 * **How to use:** `const endpoint = WebhookEndpoint.register({ id, tenantId, url, description, eventTypes, secret, createdByUserId }, now, catalogue)`.
	 * **Where to use:** the create-endpoint command handler.
	 * **Design:** named factory method (creation invariants in one place).
	 */
	public static register<TType extends string>(input: NewWebhookEndpoint<TType>, now: EpochMs, catalogue: WebhookEventCatalogue<TType>): WebhookEndpoint<TType> {
		const endpoint = new WebhookEndpoint<TType>(
			{
				...input,
				eventTypes: catalogue.subscribedTypes(input.eventTypes),
				status: "ACTIVE",
				disabledReason: null,
				disabledAt: null,
				previousSecretCiphertext: null,
				previousSecretExpiresAt: null,
				consecutiveFailures: 0,
				lastDeliveryAt: null,
				version: 0,
				createdAt: now,
				updatedAt: now,
				isDeleted: false,
				deletedAt: null,
			},
			catalogue,
		);
		endpoint._changed = true;
		return endpoint;
	}

	/**
	 * An endpoint rebuilt from stored state (clean: no save due).
	 *
	 * **How to use:** `WebhookEndpoint.restore(row, catalogue)`.
	 * **Where to use:** the endpoint repository's read path.
	 * **Design:** named factory method (rehydration, no invariant re-run).
	 */
	public static restore<TType extends string>(state: WebhookEndpointState<TType>, catalogue: WebhookEventCatalogue<TType>): WebhookEndpoint<TType> {
		return new WebhookEndpoint<TType>(state, catalogue);
	}

	/**
	 * The current state, for the repository to persist or a mapper to read.
	 *
	 * **How to use:** `repository.save(endpoint.snapshot)`.
	 * **Where to use:** persistence and read-model mapping only.
	 * **Design:** read-only snapshot (immutable state object; changes go through methods).
	 */
	public get snapshot(): WebhookEndpointState<TType> {
		return this._state;
	}

	/**
	 * The endpoint's id.
	 *
	 * **How to use:** `endpoint.id`.
	 * **Where to use:** anywhere the identity is needed.
	 * **Design:** identity accessor (entity identity).
	 */
	public get id(): string {
		return this._state.id;
	}

	/**
	 * Whether this unit of work changed it (a save is due).
	 *
	 * **How to use:** `if (endpoint.isChanged) await repository.save(endpoint)`.
	 * **Where to use:** the repository's save path.
	 * **Design:** dirty flag (Unit of Work support).
	 */
	public get isChanged(): boolean {
		return this._changed;
	}

	/**
	 * Whether a delivery of `type` goes to this endpoint now. A test is delivered to any active endpoint.
	 *
	 * **How to use:** `endpoints.filter((endpoint) => endpoint.receives(event.type))`.
	 * **Where to use:** fan-out of an event to subscribed endpoints.
	 * **Design:** domain query (Tell, Don't Ask: the rule lives with the data).
	 */
	public receives(type: string): boolean {
		if (this._state.isDeleted || this._state.status !== "ACTIVE") {
			return false;
		}
		return type === this._catalogue.testType || this._state.eventTypes.some((subscribed: TType): boolean => subscribed === type);
	}

	/**
	 * Whether it is live and switched on.
	 *
	 * **How to use:** `if (!endpoint.isActive) …`.
	 * **Where to use:** the delivery engine and command handlers.
	 * **Design:** domain query.
	 */
	public get isActive(): boolean {
		return !this._state.isDeleted && this._state.status === "ACTIVE";
	}

	/**
	 * The ciphertexts that sign a delivery now: the current secret, and the previous one during its grace.
	 *
	 * **How to use:** `const secrets = await Promise.all(endpoint.signingSecretCiphertexts(now).map(decrypt))`.
	 * **Where to use:** the delivery engine, before signing a request.
	 * **Design:** domain query (secret-rotation grace kept inside the aggregate).
	 */
	public signingSecretCiphertexts(now: EpochMs): readonly string[] {
		const { secret, previousSecretCiphertext, previousSecretExpiresAt } = this._state;
		const previousStillSigns = previousSecretCiphertext !== null && previousSecretExpiresAt !== null && previousSecretExpiresAt > now;
		return previousStillSigns ? [secret.ciphertext, previousSecretCiphertext] : [secret.ciphertext];
	}

	/**
	 * Applies a member's edit; `false` when nothing actually changed.
	 *
	 * **How to use:** `if (endpoint.changeDetails({ url }, now)) await repository.save(endpoint)`.
	 * **Where to use:** the edit-endpoint command handler.
	 * **Design:** command method guarding invariants (subscriptions re-checked; no-op edits are not writes).
	 */
	public changeDetails(details: WebhookEndpointDetails<TType>, now: EpochMs): boolean {
		this.assertLive();
		const next = {
			url: details.url ?? this._state.url,
			description: details.description ?? this._state.description,
			eventTypes: details.eventTypes === undefined ? this._state.eventTypes : this._catalogue.subscribedTypes(details.eventTypes),
		};
		const sameTypes = next.eventTypes.length === this._state.eventTypes.length && next.eventTypes.every((type, index) => this._state.eventTypes.at(index) === type);
		if (next.url === this._state.url && next.description === this._state.description && sameTypes) {
			return false;
		}
		this.apply({ ...next }, now);
		return true;
	}

	/**
	 * Switches it on; past failures are forgotten. `false` when it already was on.
	 *
	 * **How to use:** `endpoint.enable(now)`.
	 * **Where to use:** the enable-endpoint command handler.
	 * **Design:** idempotent command method.
	 */
	public enable(now: EpochMs): boolean {
		this.assertLive();
		if (this._state.status === "ACTIVE") {
			return false;
		}
		this.apply({ status: "ACTIVE", disabledReason: null, disabledAt: null, consecutiveFailures: 0 }, now);
		return true;
	}

	/**
	 * A member switches it off. `false` when it already was off.
	 *
	 * **How to use:** `endpoint.disable(now)`.
	 * **Where to use:** the disable-endpoint command handler.
	 * **Design:** idempotent command method.
	 */
	public disable(now: EpochMs): boolean {
		this.assertLive();
		if (this._state.status === "DISABLED") {
			return false;
		}
		this.apply({ status: "DISABLED", disabledReason: "MANUAL", disabledAt: now }, now);
		return true;
	}

	/**
	 * Replaces the signing secret. With `previousSignsUntil`, the old secret keeps signing (a second `v1=`)
	 * until then, so receivers can switch without dropping deliveries; `null` stops it at once.
	 *
	 * **How to use:** `endpoint.rotateSecret(sealed, now + GRACE_MS, now)`.
	 * **Where to use:** the rotate-secret command handler.
	 * **Design:** command method (zero-downtime rotation as a domain rule).
	 */
	public rotateSecret(next: SealedWebhookSecret, previousSignsUntil: EpochMs | null, now: EpochMs): void {
		this.assertLive();
		this.apply(
			{
				secret: next,
				previousSecretCiphertext: previousSignsUntil === null ? null : this._state.secret.ciphertext,
				previousSecretExpiresAt: previousSignsUntil,
			},
			now,
		);
	}

	/**
	 * Soft-deletes it; its deliveries stay in the log.
	 *
	 * **How to use:** `endpoint.remove(now)`.
	 * **Where to use:** the remove-endpoint command handler.
	 * **Design:** soft delete as a domain transition (a removed endpoint never changes again).
	 */
	public remove(now: EpochMs): void {
		this.assertLive();
		this.apply({ isDeleted: true, deletedAt: now }, now);
	}

	/**
	 * A delivery to it succeeded: the failure streak is over.
	 *
	 * **How to use:** `endpoint.recordDeliverySucceeded(now)`.
	 * **Where to use:** the delivery engine, after a 2xx.
	 * **Design:** command method (health tracking inside the aggregate).
	 */
	public recordDeliverySucceeded(now: EpochMs): void {
		this.apply({ consecutiveFailures: 0, lastDeliveryAt: now }, now);
	}

	/**
	 * A delivery to it gave up. At the threshold an active endpoint turns itself off.
	 *
	 * **How to use:** `endpoint.recordDeliveryDead(now)`, then publish `endpoint.pullEvents()`.
	 * **Where to use:** the delivery engine, when a delivery exhausts its retries.
	 * **Design:** command method recording a domain event ({@link WebhookEndpointAutoDisabled}) at the threshold.
	 */
	public recordDeliveryDead(now: EpochMs): void {
		const consecutiveFailures = this._state.consecutiveFailures + 1;
		const turnsOff = this.isActive && consecutiveFailures >= WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD;
		this.apply(
			turnsOff ? { consecutiveFailures, lastDeliveryAt: now, status: "DISABLED", disabledReason: "FAILING", disabledAt: now } : { consecutiveFailures, lastDeliveryAt: now },
			now,
		);
		if (turnsOff) {
			this.record(new WebhookEndpointAutoDisabled(now, this._state.id, this._state.tenantId, this._state.url, consecutiveFailures));
		}
	}

	/**
	 * Refuses any change to a removed endpoint (it reads as not found).
	 *
	 * **Design:** private invariant guard.
	 */
	private assertLive(): void {
		if (this._state.isDeleted) {
			throw new WebhookEndpointNotFoundError(this._state.id);
		}
	}

	/**
	 * Merges a change into the state, stamps `updatedAt` and marks the aggregate dirty.
	 *
	 * **Design:** private single mutation point (every change is stamped and tracked the same way).
	 */
	private apply(change: MutableField<TType>, now: EpochMs): void {
		this._state = { ...this._state, ...change, updatedAt: now };
		this._changed = true;
	}
}
