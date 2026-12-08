import { Module } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { Prisma } from "@prisma/client";

import { InTransactionEventRegistry } from "@kit/core";
import { IntegrationEventMapperRegistry } from "../../application/events/integration-event-mapper";
import { OutboxModule } from "../outbox/outbox.module";
import { PlatformOutboxService } from "../outbox/platform-outbox.service";
import { AFTER_COMMIT_PUBLISHER, type AfterCommitPublisher } from "./after-commit-publisher";
import { PlatformTransactions } from "./platform-transactions";
import { TransactionalEventDispatcher } from "./transactional-event-dispatcher";

export { AFTER_COMMIT_PUBLISHER } from "./after-commit-publisher";

/** Publishes each committed event on Nest's `EventBus` (its handlers run after the commit, never inside it). */
export function eventBusAfterCommitPublisher(eventBus: Pick<EventBus, "publish">): AfterCommitPublisher {
	return {
		publish(event): Promise<void> {
			eventBus.publish(event);
			return Promise.resolve();
		},
	};
}

@Module({
	imports: [OutboxModule],
	providers: [
		{
			provide: InTransactionEventRegistry,
			useFactory: (): InTransactionEventRegistry<Prisma.TransactionClient> => new InTransactionEventRegistry<Prisma.TransactionClient>(),
		},
		{
			provide: IntegrationEventMapperRegistry,
			useFactory: (): IntegrationEventMapperRegistry => new IntegrationEventMapperRegistry(),
		},
		{
			provide: TransactionalEventDispatcher,
			inject: [InTransactionEventRegistry, IntegrationEventMapperRegistry, PlatformOutboxService],
			useFactory: (
				handlers: InTransactionEventRegistry<Prisma.TransactionClient>,
				mappers: IntegrationEventMapperRegistry,
				outbox: PlatformOutboxService,
			): TransactionalEventDispatcher<Prisma.TransactionClient> => new TransactionalEventDispatcher(handlers, mappers, outbox),
		},
		{
			provide: AFTER_COMMIT_PUBLISHER,
			inject: [EventBus],
			useFactory: eventBusAfterCommitPublisher,
		},
		PlatformTransactions,
	],
	exports: [InTransactionEventRegistry, IntegrationEventMapperRegistry, TransactionalEventDispatcher, AFTER_COMMIT_PUBLISHER, PlatformTransactions],
})
export class UnitOfWorkModule {}
