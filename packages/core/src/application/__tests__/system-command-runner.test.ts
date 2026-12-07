import { describe, expect, it } from "vitest";
import { z } from "zod";

import { epochMs, type EpochMs } from "../../contracts/epoch-ms";
import { DomainError } from "../../domain/domain-error";
import { defineActorContext, type ActorContext, type ActorContextModel } from "../actor-context";
import type { Clock } from "../clock.port";
import type { CommandAuditPort, SystemCommandAuditEntry, SystemCommandOrigin } from "../ports/command-audit.port";
import type { CorrelationScopePort } from "../ports/correlation-scope.port";
import type { OperationalAlert, OperationalAlertPort } from "../ports/operational-alert.port";
import { commandInput, SystemCommandRunner, UNSERIALIZABLE_COMMAND_INPUT } from "../system-command-runner";

const OperationSchema = z.enum(["outbox.enqueue", "reports.nightly"]);
type Operation = z.output<typeof OperationSchema>;

const ACTORS: ActorContextModel<Operation> = defineActorContext(OperationSchema);

const STARTED_AT: EpochMs = epochMs(1_700_000_000_000);
const FINISHED_AT: EpochMs = epochMs(1_700_000_000_250);
const ORIGIN: SystemCommandOrigin = { kind: "job", name: "rewards.auto-publish" };
const CORRELATION_ID = "system-command-correlation";
const ACTING_USER_ID = "user-on-whose-behalf";
const COMMITTED = "committed";

class StepClock implements Clock {
	private _first = true;

	public constructor(
		private readonly _start: EpochMs,
		private readonly _end: EpochMs,
	) {}

	public now(): EpochMs {
		if (this._first) {
			this._first = false;
			return this._start;
		}
		return this._end;
	}
}

/** Records entries; `failing` makes every write reject, like a database outage on the audit table. */
class RecordingAudit implements CommandAuditPort {
	public readonly entries: SystemCommandAuditEntry[] = [];

	public constructor(private readonly _failing: boolean) {}

	public record(entry: SystemCommandAuditEntry): Promise<void> {
		if (this._failing) {
			return Promise.reject(new Error("audit_logs is unavailable"));
		}
		this.entries.push(entry);
		return Promise.resolve();
	}
}

/** Opens one fixed id and records which ids the work ran under. */
class FixedCorrelationScope implements CorrelationScopePort {
	public readonly opened: string[] = [];

	public run<TResult>(work: (correlationId: string) => Promise<TResult>): Promise<TResult> {
		this.opened.push(CORRELATION_ID);
		return work(CORRELATION_ID);
	}
}

class RecordingAlerts implements OperationalAlertPort {
	public readonly alerts: OperationalAlert[] = [];

	public raise(alert: OperationalAlert): void {
		this.alerts.push(alert);
	}
}

class PermissionDeniedError extends DomainError {
	public readonly code = "PERMISSION_DENIED";

	public constructor() {
		super("You do not have permission to perform this action.", { action: "publish" });
	}
}

class ResetPasswordCommand {
	public constructor(
		public readonly password: string,
		public readonly actor: ActorContext,
	) {}
}

class BigIntCommand {
	public constructor(public readonly amountMinor: bigint) {}
}

class CyclicCommand {
	public self: CyclicCommand | null = null;
}

/** A command whose `toJSON` answers nothing, so `JSON.stringify` returns `undefined` instead of text. */
class VanishingCommand {
	public toJSON(): undefined {
		return undefined;
	}
}

interface Harness {
	readonly runner: SystemCommandRunner<Operation>;
	readonly audit: RecordingAudit;
	readonly alerts: RecordingAlerts;
	readonly correlation: FixedCorrelationScope;
}

function harness(auditFails = false): Harness {
	const audit = new RecordingAudit(auditFails);
	const alerts = new RecordingAlerts();
	const correlation = new FixedCorrelationScope();
	const runner = new SystemCommandRunner({ clock: new StepClock(STARTED_AT, FINISHED_AT), audit, correlation, alerts }, OperationSchema);
	return { runner, audit, alerts, correlation };
}

const committed = (): Promise<string> => Promise.resolve(COMMITTED);

function failing(error: Error): () => Promise<string> {
	return (): Promise<string> => Promise.reject(error);
}

/** The one audit entry a run wrote. */
function onlyEntry(audit: RecordingAudit): SystemCommandAuditEntry {
	const [entry] = audit.entries;
	expect(audit.entries).toHaveLength(1);
	return z.custom<SystemCommandAuditEntry>(() => entry !== undefined).parse(entry);
}

describe("SystemCommandRunner", () => {
	it("writes one success entry with the command, the system actor, its acting user and the scope's correlation id", async () => {
		const { runner, audit, correlation } = harness();
		const actor = ACTORS.systemActor("outbox.enqueue", "job", "org-1", "Auto publish", ACTING_USER_ID);

		await expect(runner.run(new ResetPasswordCommand("s3cret", actor), ORIGIN, committed)).resolves.toBe(COMMITTED);

		expect(correlation.opened).toEqual([CORRELATION_ID]);
		expect(onlyEntry(audit)).toMatchObject({
			originKind: "job",
			originName: "rewards.auto-publish",
			commandName: "ResetPasswordCommand",
			operation: "outbox.enqueue",
			tenantId: "org-1",
			actorUserId: ACTING_USER_ID,
			correlationId: CORRELATION_ID,
			outcome: "success",
			errorCode: null,
			error: null,
			durationMs: 250,
			occurredAt: FINISHED_AT,
			input: {
				password: "s3cret",
				actor: { kind: "system", operation: "outbox.enqueue", tenantId: "org-1", origin: "job", actorUserId: ACTING_USER_ID, reason: "Auto publish" },
			},
		});
	});

	it("writes one failure entry and rethrows a domain error with its code", async () => {
		const denied = new PermissionDeniedError();
		const { runner, audit } = harness();

		await expect(
			runner.run(new ResetPasswordCommand("s3cret", ACTORS.systemActor("outbox.enqueue", "job", null, "Auto publish", null)), ORIGIN, failing(denied)),
		).rejects.toBe(denied);

		expect(onlyEntry(audit)).toMatchObject({ outcome: "failure", errorCode: "PERMISSION_DENIED", error: denied, actorUserId: null });
	});

	it("records INTERNAL_ERROR for a non-domain failure and still rethrows it", async () => {
		const crash = new Error("broker down");
		const { runner, audit } = harness();

		await expect(runner.run(new ResetPasswordCommand("s3cret", ACTORS.systemActor("outbox.enqueue", "cron", null, "Tick", null)), ORIGIN, failing(crash))).rejects.toBe(crash);

		// The code says only "internal error"; the thrown error itself goes to the audit adapter, which records why.
		expect(onlyEntry(audit)).toMatchObject({ errorCode: "INTERNAL_ERROR", error: crash });
	});

	it("returns a committed command's result and raises an alert when the audit write fails, so the queue does not retry it", async () => {
		const { runner, alerts } = harness(true);

		await expect(runner.run(new ResetPasswordCommand("s3cret", ACTORS.systemActor("outbox.enqueue", "job", null, "Auto publish", null)), ORIGIN, committed)).resolves.toBe(
			COMMITTED,
		);

		expect(alerts.alerts).toEqual([
			{
				event: "system_command.audit_write_failed",
				message: "A system command ran but its audit row was not written.",
				facts: {
					commandName: "ResetPasswordCommand",
					originKind: "job",
					originName: "rewards.auto-publish",
					correlationId: CORRELATION_ID,
					commandSucceeded: true,
					auditError: "audit_logs is unavailable",
				},
			},
		]);
	});

	it("rethrows the command's own failure, not the audit failure, and still raises the alert", async () => {
		const crash = new Error("broker down");
		const { runner, alerts } = harness(true);

		await expect(runner.run(new ResetPasswordCommand("s3cret", ACTORS.systemActor("outbox.enqueue", "job", null, "Auto publish", null)), ORIGIN, failing(crash))).rejects.toBe(
			crash,
		);

		expect(alerts.alerts.map((alert: OperationalAlert) => alert.facts.commandSucceeded)).toEqual([false]);
	});

	it("audits no actor for a command without one, or whose actor names an operation outside the catalogue", async () => {
		const { runner, audit } = harness();
		const foreign = { kind: "system", operation: "not.in.catalogue", origin: "job", tenantId: "org-1", actorUserId: null, reason: "Foreign" } satisfies ActorContext;

		await runner.run(new BigIntCommand(12_345_678_901_234_567_890n), ORIGIN, committed);
		await runner.run(new ResetPasswordCommand("s3cret", foreign), ORIGIN, committed);

		expect(audit.entries.map((entry: SystemCommandAuditEntry) => [entry.operation, entry.tenantId, entry.actorUserId])).toEqual([
			[null, null, null],
			[null, null, null],
		]);
		expect(audit.entries.map((entry: SystemCommandAuditEntry) => entry.input)).toContainEqual({ amountMinor: "12345678901234567890" });
	});
});

describe("commandInput", () => {
	it("writes a bigint as its decimal string", () => {
		expect(commandInput(new BigIntCommand(42n))).toEqual({ amountMinor: "42" });
	});

	it("records a cyclic command as unserializable instead of throwing", () => {
		const command = new CyclicCommand();
		command.self = command;

		expect(commandInput(command)).toEqual(UNSERIALIZABLE_COMMAND_INPUT);
	});

	it("records a command that serializes to nothing as unserializable instead of throwing", () => {
		expect(commandInput(new VanishingCommand())).toEqual(UNSERIALIZABLE_COMMAND_INPUT);
	});
});
