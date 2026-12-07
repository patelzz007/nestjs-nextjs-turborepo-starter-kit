import type { BoundInTransactionHandler } from "./in-transaction-event-handler";

/**
 * The in-transaction handlers of one transaction client type, in registration order.
 *
 * **How to use:** `registry.register(bindInTransactionHandler(handler, scopeFactory))` at boot; the dispatcher reads `snapshot()`.
 * **Where to use:** the product's unit-of-work module (one registry per transaction client type).
 * **Design:** Registry (handlers added by their own modules: Open/Closed for new handlers).
 */
export class InTransactionEventRegistry<TDb> {
	private readonly _handlers: BoundInTransactionHandler<TDb>[] = [];

	/**
	 * Adds a handler; it runs after those registered before it.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** module initialisation.
	 * **Design:** append-only registration (deterministic order).
	 */
	public register(handler: BoundInTransactionHandler<TDb>): void {
		this._handlers.push(handler);
	}

	/**
	 * A copy: a handler registered while a drain iterates does not change that drain.
	 *
	 * **How to use:** `for (const handler of registry.snapshot()) …`.
	 * **Where to use:** the in-transaction event dispatcher.
	 * **Design:** defensive copy.
	 */
	public snapshot(): readonly BoundInTransactionHandler<TDb>[] {
		return [...this._handlers];
	}
}
