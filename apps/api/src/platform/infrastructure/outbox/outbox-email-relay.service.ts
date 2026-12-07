import { Inject, Injectable, Logger } from "@nestjs/common";
import { nowEpochMs } from "@workspace/shared";

import { runWithSystemRlsContext } from "../../../prisma/rls-context";
import { OutboxDispatchRepository } from "./outbox-dispatch.repository";
import { OUTBOX_PUBLISH_OPERATION } from "./outbox-operations";
import type { OutboxClock, OutboxHandOffOutcome, OutboxHandOffSummary } from "@kit/outbox";
import { OutboxEmailRelay, OutboxEmailRouteRegistry, type OutboxEmailRelayStore } from "./outbox-email-relay";

const SYSTEM_CLOCK: OutboxClock = { nowEpochMs: (): number => nowEpochMs() };

/**
 * The email relay with its database session: every claim and state change
 * runs as the `outbox.publish` system operation. Used by the outbox sweep
 * (crash backstop) and by the notifications after-commit nudge.
 */
@Injectable()
export class OutboxEmailRelayService {
	private readonly logger: Logger = new Logger(OutboxEmailRelayService.name);
	private readonly relay: OutboxEmailRelay;

	public constructor(@Inject(OutboxDispatchRepository) store: OutboxEmailRelayStore, @Inject(OutboxEmailRouteRegistry) routes: Pick<OutboxEmailRouteRegistry, "current">) {
		this.relay = new OutboxEmailRelay(store, routes, SYSTEM_CLOCK, this.logger);
	}

	/**
	 * One sweep over due email requests, as `outbox.publish`.
	 *
	 * **How to use:** `await service.relayDue()`.
	 * **Where to use:** the outbox publish processor (crash backstop).
	 * **Design:** Decorator over the kit relay (adds the RLS system context).
	 */
	public relayDue(): Promise<OutboxHandOffSummary | null> {
		return runWithSystemRlsContext(OUTBOX_PUBLISH_OPERATION, async (): Promise<OutboxHandOffSummary | null> => this.relay.relayDue());
	}

	/**
	 * Hands off one request right after its transaction committed, as `outbox.publish`.
	 *
	 * **How to use:** `await service.relayOne(outboxEventId)`.
	 * **Where to use:** the notifications after-commit nudge.
	 * **Design:** Decorator over the kit relay.
	 */
	public relayOne(outboxEventId: string): Promise<OutboxHandOffOutcome> {
		return runWithSystemRlsContext(OUTBOX_PUBLISH_OPERATION, async (): Promise<OutboxHandOffOutcome> => this.relay.relayOne(outboxEventId));
	}
}
