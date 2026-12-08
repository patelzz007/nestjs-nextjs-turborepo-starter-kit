import { epochMs, nowEpochMs, type EpochMs, type PlatformEventId, type PlatformEventInput } from "@workspace/shared";
import type { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { DomainEvent, InTransactionEventRegistry } from "@kit/core";
import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { systemActor } from "../../../application/actor-context";
import { IntegrationEventMapperRegistry } from "../../../application/events/integration-event-mapper";
import type { AfterCommitPublisher } from "../after-commit-publisher";
import { PlatformTransactions, type TransactionScope } from "../platform-transactions";
import { TransactionalEventDispatcher, type TransactionalOutboxWriter } from "../transactional-event-dispatcher";

const EVENT_ID: PlatformEventId = "8d0f3b0e-1f7a-4c55-9d1e-2f1a6b7c8d90";
const RECORD: PlatformEventInput = {
	type: "session.action",
	payload: { action: "logout-all", userId: EVENT_ID, status: "succeeded", error: null, durationMs: 3 },
};

class Probed extends DomainEvent {
	public readonly eventName = "platform.Probed";

	public constructor(occurredAt: EpochMs) {
		super(occurredAt);
	}
}

/** Records what reached the outbox (inside the transaction) and the publisher (after it). */
class Trace implements TransactionalOutboxWriter, AfterCommitPublisher {
	public readonly steps: string[] = [];

	public enqueueInTransaction(): Promise<PlatformEventId> {
		this.steps.push("outbox");
		return Promise.resolve(EVENT_ID);
	}

	public publish(event: DomainEvent): Promise<void> {
		this.steps.push(`publish:${event.eventName}`);
		return Promise.resolve();
	}
}

describe("PlatformTransactions", () => {
	it("hands the work the transaction client and the event collector, writes the outbox inside and publishes after", async () => {
		const prisma = new RecordingPrisma();
		const trace = new Trace();
		const mappers = new IntegrationEventMapperRegistry();
		mappers.register({ map: (event: DomainEvent): PlatformEventInput | null => (event instanceof Probed ? RECORD : null) });
		const transactions = new PlatformTransactions(
			prisma.transactions(),
			new TransactionalEventDispatcher<Prisma.TransactionClient>(new InTransactionEventRegistry(), mappers, trace),
			trace,
		);

		const seen = await transactions.runSystemOperation(
			"outbox.enqueue",
			systemActor("outbox.enqueue", "job", null, "Probe", null),
			async ({ db, events }: TransactionScope) => {
				events.collect(new Probed(epochMs(nowEpochMs())));
				trace.steps.push("work");
				return db.sampleCategory.count();
			},
		);

		expect(seen).toBe(0);
		expect(trace.steps).toStrictEqual(["work", "outbox", "publish:platform.Probed"]);
		expect(prisma.operations()).toContain("sampleCategory.count");
	});
});
