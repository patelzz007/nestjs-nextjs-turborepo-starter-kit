import { describe, expect, it } from "vitest";

import { BROADCAST_QUEUE } from "../../../application/ports/notifications.tokens";
import { BullMqBroadcastQueue } from "../broadcast-queues";
import { NotificationsQueueDisabledModule } from "../notifications-queue-disabled.module";
import { NotificationsQueueModule } from "../notifications-queue.module";
import { notificationsQueueWiring } from "../notifications-queue.wiring";

describe("notificationsQueueWiring", () => {
	it("wires BullMQ queues and their processors when Redis is configured", () => {
		const wiring = notificationsQueueWiring("redis://localhost:6379");

		expect(wiring.imports).toEqual([NotificationsQueueModule]);
		expect(wiring.providers).toContainEqual({ provide: BROADCAST_QUEUE, useExisting: BullMqBroadcastQueue });
	});

	it("wires the inline queues without Redis", () => {
		const wiring = notificationsQueueWiring(undefined);

		expect(wiring.imports).toEqual([NotificationsQueueDisabledModule]);
		expect(wiring.providers).not.toContainEqual({ provide: BROADCAST_QUEUE, useExisting: BullMqBroadcastQueue });
	});
});
