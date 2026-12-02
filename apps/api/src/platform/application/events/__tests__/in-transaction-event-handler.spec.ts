import { epochMs, type EpochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { DomainEvent } from "../../../domain/domain-event";
import { bindInTransactionHandler, type InTransactionEventHandler } from "../in-transaction-event-handler";
import { TransactionalEventCollector } from "../transactional-event-collector";

const NOW: EpochMs = epochMs(1_792_195_200_000);

class RewardPublished extends DomainEvent {
	public readonly eventName = "rewards.RewardPublished";

	public constructor(occurredAt: EpochMs) {
		super(occurredAt);
	}
}

class RewardArchived extends DomainEvent {
	public readonly eventName = "rewards.RewardArchived";

	public constructor(occurredAt: EpochMs) {
		super(occurredAt);
	}
}

/** Records each published event it handles, with the scope it was given. */
class RecordingPublishedHandler implements InTransactionEventHandler<RewardPublished, string> {
	public readonly handled: { readonly event: RewardPublished; readonly scope: string }[] = [];

	public accepts(event: DomainEvent): event is RewardPublished {
		return event instanceof RewardPublished;
	}

	public handle(event: RewardPublished, scope: string): Promise<void> {
		this.handled.push({ event, scope });
		return Promise.resolve();
	}
}

describe("bindInTransactionHandler", () => {
	it("hands an accepted event to the handler with a scope built over the transaction", async () => {
		const handler = new RecordingPublishedHandler();
		const bound = bindInTransactionHandler(handler, { create: (db: string): string => `scope over ${db}` });
		const event = new RewardPublished(NOW);

		await bound.handle(event, "tx-1", new TransactionalEventCollector());

		expect(bound.accepts(event)).toBe(true);
		expect(handler.handled).toEqual([{ event, scope: "scope over tx-1" }]);
	});

	it("never hands the handler an event it does not accept, building no scope for it", async () => {
		const handler = new RecordingPublishedHandler();
		const scopes: string[] = [];
		const bound = bindInTransactionHandler(handler, {
			create: (db: string): string => {
				scopes.push(db);
				return db;
			},
		});

		await bound.handle(new RewardArchived(NOW), "tx-1", new TransactionalEventCollector());

		expect(bound.accepts(new RewardArchived(NOW))).toBe(false);
		expect(handler.handled).toEqual([]);
		expect(scopes).toEqual([]);
	});
});
