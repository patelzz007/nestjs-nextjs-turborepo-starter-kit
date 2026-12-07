import type { DomainEvent } from "./domain-event";

/**
 * The root of a consistency boundary: it records the domain events its changes raise, for the unit of work to collect.
 *
 * **How to use:** `class Reward extends AggregateRoot<RewardEvent> { publish(now) { …; this.record(new RewardPublished(now, this.id)) } }`.
 * **Where to use:** every DDD aggregate root of a bounded context.
 * **Design:** DDD aggregate root base (events recorded inside, published outside: the aggregate stays I/O-free).
 */
export abstract class AggregateRoot<TEvent extends DomainEvent> {
	private readonly _pendingEvents: TEvent[] = [];

	/**
	 * Records an event the current change raised.
	 *
	 * **How to use:** `this.record(new RewardPublished(now, this.id))`.
	 * **Where to use:** inside the aggregate's command methods only (protected).
	 * **Design:** protected template step for subclasses.
	 */
	protected record(event: TEvent): void {
		this._pendingEvents.push(event);
	}

	/**
	 * Returns and clears the recorded events. Called once by the UnitOfWork collector.
	 *
	 * **How to use:** `collector.collectFrom(aggregate)` (which calls this).
	 * **Where to use:** the unit of work's event collection, after a save.
	 * **Design:** drain operation (each event is handed out exactly once).
	 */
	public pullEvents(): readonly TEvent[] {
		return this._pendingEvents.splice(0, this._pendingEvents.length);
	}
}
