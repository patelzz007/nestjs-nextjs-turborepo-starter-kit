import type { AggregateRoot } from "../../domain/aggregate-root";
import type { DomainEvent } from "../../domain/domain-event";

/**
 * Events recorded during one unit of work, drained in rounds by the dispatcher.
 *
 * **How to use:** one per unit of work: repositories call `collectFrom(aggregate)` after a save; the dispatcher calls `take()`.
 * **Where to use:** the unit of work's transaction scope.
 * **Design:** Collecting Parameter (events gathered across repositories, dispatched in one place).
 */
export class TransactionalEventCollector {
	private readonly _pending: DomainEvent[] = [];

	/**
	 * Records one event raised outside an aggregate.
	 *
	 * **How to use:** `collector.collect(new WebhookEventRecorded(now, id, tenantId))`.
	 * **Where to use:** repositories and scopes that raise events themselves.
	 * **Design:** append.
	 */
	public collect(event: DomainEvent): void {
		this._pending.push(event);
	}

	/**
	 * Drains an aggregate's recorded events into this unit of work.
	 *
	 * **How to use:** `collector.collectFrom(endpoint)` after saving it.
	 * **Where to use:** repository save methods.
	 * **Design:** drain-and-append (each event collected once).
	 */
	public collectFrom(aggregate: AggregateRoot<DomainEvent>): void {
		for (const event of aggregate.pullEvents()) {
			this._pending.push(event);
		}
	}

	/**
	 * How many events wait to be dispatched.
	 *
	 * **How to use:** `while (collector.pendingCount() > 0) …`.
	 * **Where to use:** the dispatcher's drain loop.
	 * **Design:** query.
	 */
	public pendingCount(): number {
		return this._pending.length;
	}

	/**
	 * Removes and returns every event recorded since the last take.
	 *
	 * **How to use:** `const round = collector.take()`.
	 * **Where to use:** the dispatcher (handlers may record more: drained in rounds).
	 * **Design:** drain operation.
	 */
	public take(): readonly DomainEvent[] {
		return this._pending.splice(0, this._pending.length);
	}
}
