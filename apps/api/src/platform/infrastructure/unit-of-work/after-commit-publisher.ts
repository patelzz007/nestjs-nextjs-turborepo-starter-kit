import type { DomainEvent } from "@kit/core";

/** After-commit publisher token. The Nest `EventBus` is the adapter (`UnitOfWorkModule`). */
export const AFTER_COMMIT_PUBLISHER = Symbol("AFTER_COMMIT_PUBLISHER");

/** Publishes a domain event in-process once its unit of work committed. The Nest `EventBus` is the adapter. */
export interface AfterCommitPublisher {
	publish(event: DomainEvent): Promise<void>;
}
