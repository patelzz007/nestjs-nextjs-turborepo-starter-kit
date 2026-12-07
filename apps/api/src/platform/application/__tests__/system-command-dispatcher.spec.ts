import { Command } from "@nestjs/cqrs";
import { epochMs, LIST_SLOT_INDEX, type EpochMs } from "@workspace/shared";
import { z } from "zod";
import { describe, expect, it } from "vitest";

import type { Clock, CommandAuditPort, CorrelationScopePort, OperationalAlert, OperationalAlertPort, SystemCommandAuditEntry } from "@kit/core";
import { systemActor, type ActorContext } from "../actor-context";
import { AuthorizationDeniedError } from "../../domain/errors/authorization-denied.error";
import { SystemCommandDispatcher } from "../system-command-dispatcher";

const AT: EpochMs = epochMs(1_700_000_000_000);
const CORRELATION_ID = "dispatch-correlation";

class FixedClock implements Clock {
	public now(): EpochMs {
		return AT;
	}
}

class RecordingAudit implements CommandAuditPort {
	public readonly entries: SystemCommandAuditEntry[] = [];

	public record(entry: SystemCommandAuditEntry): Promise<void> {
		this.entries.push(entry);
		return Promise.resolve();
	}
}

class FixedCorrelationScope implements CorrelationScopePort {
	public run<TResult>(work: (correlationId: string) => Promise<TResult>): Promise<TResult> {
		return work(CORRELATION_ID);
	}
}

class RecordingAlerts implements OperationalAlertPort {
	public readonly alerts: OperationalAlert[] = [];

	public raise(alert: OperationalAlert): void {
		this.alerts.push(alert);
	}
}

/** The command bus: records what it executed, then resolves with "committed" or rejects with `failure`. */
class RecordingBus {
	public readonly executed: object[] = [];

	public constructor(private readonly failure: Error | null) {}

	public execute<TResult>(command: Command<TResult>): Promise<TResult> {
		this.executed.push(command);
		if (this.failure !== null) {
			return Promise.reject(this.failure);
		}
		return Promise.resolve(z.custom<TResult>(() => true).parse("committed"));
	}
}

class PublishRewardCommand extends Command<string> {
	public constructor(public readonly actor: ActorContext) {
		super();
	}
}

function dispatcherWith(bus: RecordingBus, audit: RecordingAudit): SystemCommandDispatcher {
	return new SystemCommandDispatcher(bus, new FixedClock(), audit, new FixedCorrelationScope(), new RecordingAlerts());
}

describe("SystemCommandDispatcher", () => {
	it("executes the command on the bus once and audits it under this product's operation catalogue", async () => {
		const bus = new RecordingBus(null);
		const audit = new RecordingAudit();
		const command = new PublishRewardCommand(systemActor("outbox.enqueue", "job", "org-1", "Auto publish", null));

		await expect(dispatcherWith(bus, audit).dispatch(command, { kind: "job", name: "rewards.auto-publish" })).resolves.toBe("committed");

		expect(bus.executed).toEqual([command]);
		expect(audit.entries[LIST_SLOT_INDEX.first]).toMatchObject({ commandName: "PublishRewardCommand", operation: "outbox.enqueue", tenantId: "org-1", outcome: "success" });
	});

	it("audits this product's domain error code and rethrows it", async () => {
		const denied = new AuthorizationDeniedError("publish", "Reward");
		const audit = new RecordingAudit();
		const command = new PublishRewardCommand(systemActor("outbox.enqueue", "cron", null, "Tick", null));

		await expect(dispatcherWith(new RecordingBus(denied), audit).dispatch(command, { kind: "cron", name: "rewards.tick" })).rejects.toBe(denied);

		expect(audit.entries[LIST_SLOT_INDEX.first]).toMatchObject({ outcome: "failure", errorCode: "PERMISSION_DENIED", correlationId: CORRELATION_ID });
	});
});
