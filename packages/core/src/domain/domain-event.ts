import type { EpochMs } from "../contracts/epoch-ms";

/**
 * A fact that happened in the domain, named in the past tense and stamped with when it happened.
 *
 * **How to use:** `class RewardPublished extends DomainEvent { public readonly eventName = "rewards.RewardPublished"; … }`.
 * **Where to use:** a bounded context's domain layer; recorded by aggregates, handled after (or within) the commit.
 * **Design:** DDD domain event base (immutable value; subclasses add the event's data, never behaviour).
 */
export abstract class DomainEvent {
	/** "<context>.<PastTenseName>", e.g. "rewards.RewardPublished". Unique across the app. */
	public abstract readonly eventName: string;
	/** When the fact happened (epoch ms). */
	public readonly occurredAt: EpochMs;

	/**
	 * Stamps the event with when it happened.
	 *
	 * **How to use:** `super(now)` from the subclass constructor.
	 * **Where to use:** subclasses only (protected).
	 * **Design:** protected constructor (the base is never instantiated alone).
	 */
	protected constructor(occurredAt: EpochMs) {
		this.occurredAt = occurredAt;
	}
}
