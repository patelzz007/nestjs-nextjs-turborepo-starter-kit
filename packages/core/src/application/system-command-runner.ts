import { z } from "zod";

import { ApiErrorCodes } from "../contracts/api-error";
import { CaughtValueSchema, caughtValueError, caughtValueMessage } from "../contracts/caught-value";
import { JsonValueSchema, type JsonValue } from "../contracts/json";
import { DomainError } from "../domain/domain-error";
import type { Clock } from "./clock.port";
import { SystemCommandAuditEntrySchema, type CommandAuditPort, type SystemCommandOrigin } from "./ports/command-audit.port";
import type { CorrelationScopePort } from "./ports/correlation-scope.port";
import type { OperationalAlertPort } from "./ports/operational-alert.port";

/** What the audit row stores when a command's fields cannot be written as JSON (a cycle, say). */
export const UNSERIALIZABLE_COMMAND_INPUT: JsonValue = { unserializable: true };

/** What a {@link SystemCommandRunner} writes to and reads from. */
export interface SystemCommandRunnerDependencies {
	readonly clock: Clock;
	readonly audit: CommandAuditPort;
	readonly correlation: CorrelationScopePort;
	readonly alerts: OperationalAlertPort;
}

type Execution<TResult> = { readonly ok: true; readonly result: TResult } | { readonly ok: false; readonly error: Error };

/** The audit facts read from a command's own fields. */
interface CommandFacts {
	readonly originKind: SystemCommandOrigin["kind"];
	readonly originName: string;
	readonly commandName: string;
	readonly input: JsonValue;
	readonly operation: string | null;
	readonly tenantId: string | null;
	readonly actorUserId: string | null;
}

/**
 * Runs one system command (job, cron, CLI, bootstrap, consumer) and writes its audit row. The command and the
 * audit row share one correlation id, which every transaction the command opens stamps too. Framework-free: the
 * product passes how to execute the command (its command bus), so the runner never depends on one.
 *
 * A failed command rethrows its own error. A command that succeeded but whose audit row could not be written is
 * NOT failed: its work already committed, and rethrowing would make the queue retry it. The runner raises an
 * alert-level event instead and returns the result.
 *
 * **How to use:** `await runner.run(command, { kind: "job", name: "outbox.relay" }, () => commandBus.execute(command))`.
 * **Where to use:** every non-request entry point (jobs, cron, CLI, bootstrap, consumers).
 * **Design:** Decorator around command execution (audit + correlation added, the command's own outcome unchanged);
 * the command bus, audit sink, clock and alerts are injected (Dependency Inversion).
 */
export class SystemCommandRunner<TOperation extends string> {
	private readonly _commandActorSchema: z.ZodType<{
		readonly actor: { readonly operation: TOperation; readonly tenantId: string | null; readonly actorUserId: string | null };
	}>;
	private readonly _dependencies: SystemCommandRunnerDependencies;

	/**
	 * Binds the runner to its collaborators and the product's system-operation catalogue.
	 *
	 * @param operationSchema the product's system-operation catalogue: a command's actor is audited only when its operation is in it.
	 *
	 * **How to use:** `new SystemCommandRunner({ correlation, clock, audit, alerts }, SystemOperationSchema)`.
	 * **Where to use:** the product's composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(dependencies: SystemCommandRunnerDependencies, operationSchema: z.ZodType<TOperation>) {
		this._dependencies = dependencies;
		this._commandActorSchema = z.looseObject({
			actor: z.object({
				kind: z.literal("system"),
				operation: operationSchema,
				tenantId: z.string().min(1).nullable(),
				actorUserId: z.string().min(1).nullable(),
			}),
		});
	}

	/**
	 * Runs the command under a fresh correlation id and records its audit row; a failed command rethrows its own error.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** execute → audit (an audit failure alerts, never fails committed work).
	 */
	public run<TResult>(command: object, origin: SystemCommandOrigin, execute: () => Promise<TResult>): Promise<TResult> {
		return this._dependencies.correlation.run(async (correlationId: string): Promise<TResult> => {
			const startedAt = this._dependencies.clock.now();
			const execution: Execution<TResult> = await executed(execute);
			const finishedAt = this._dependencies.clock.now();
			try {
				await this._dependencies.audit.record(
					SystemCommandAuditEntrySchema.parse({
						...this.facts(command, origin),
						correlationId,
						outcome: execution.ok ? "success" : "failure",
						errorCode: execution.ok ? null : execution.error instanceof DomainError ? execution.error.code : ApiErrorCodes.INTERNAL_ERROR,
						error: execution.ok ? null : execution.error,
						durationMs: finishedAt - startedAt,
						occurredAt: finishedAt,
					}),
				);
			} catch (auditError) {
				this._dependencies.alerts.raise({
					event: "system_command.audit_write_failed",
					message: "A system command ran but its audit row was not written.",
					facts: {
						commandName: command.constructor.name,
						originKind: origin.kind,
						originName: origin.name,
						correlationId,
						commandSucceeded: execution.ok,
						auditError: caughtValueMessage(CaughtValueSchema.safeParse(auditError).data),
					},
				});
			}
			if (!execution.ok) {
				throw execution.error;
			}
			return execution.result;
		});
	}

	/**
	 * What the audit row says about the command: its origin, name, input and (when it carries one) its system actor.
	 *
	 * **Design:** private zod-guarded extraction (a command without a catalogued actor is still audited).
	 */
	private facts(command: object, origin: SystemCommandOrigin): CommandFacts {
		const actor = this._commandActorSchema.safeParse(command);
		return {
			originKind: origin.kind,
			originName: origin.name,
			commandName: command.constructor.name,
			input: commandInput(command),
			operation: actor.success ? actor.data.actor.operation : null,
			tenantId: actor.success ? actor.data.actor.tenantId : null,
			actorUserId: actor.success ? actor.data.actor.actorUserId : null,
		};
	}
}

/**
 * Runs `execute`, turning whatever it throws into an `Error`.
 *
 * **Design:** private promise → result-union adapter.
 */
async function executed<TResult>(execute: () => Promise<TResult>): Promise<Execution<TResult>> {
	try {
		const result = await execute();
		return { ok: true, result };
	} catch (error) {
		return { ok: false, error: caughtValueError(CaughtValueSchema.safeParse(error).data) };
	}
}

/**
 * JSON writes a `bigint` as its decimal string instead of throwing. `key` is the replacer's first argument (unused).
 *
 * **Design:** private `JSON.stringify` replacer (zod-guarded, no `typeof`).
 */
function bigintAsString(key: string, value: JsonReplacerValue): JsonReplacerValue {
	const big = z.bigint().safeParse(value);
	return big.success ? big.data.toString() : value;
}

/** A value `JSON.stringify` hands its replacer. */
type JsonReplacerValue = object | string | number | boolean | bigint | symbol | null | undefined;

/**
 * JSON of the command's own fields; the audit adapter redacts secrets before the
 * row is stored. Never throws: a `bigint` becomes its decimal string, and a
 * value JSON cannot represent (a cycle) is recorded as {@link UNSERIALIZABLE_COMMAND_INPUT},
 * because a command must not fail on its own audit description.
 *
 * **How to use:** `input: commandInput(command)`.
 * **Where to use:** audit rows that describe a command.
 * **Design:** total function (never throws; a sentinel for the unrepresentable).
 */
export function commandInput(command: object): JsonValue {
	try {
		// `JSON.stringify` answers `undefined`, not text, for a command whose `toJSON` returns nothing; parsing that
		// throws, so it is caught here with the cycle. The `JSON.parse` result is validated at once, so its untyped
		// value never escapes.
		return JsonValueSchema.parse(JSON.parse(JSON.stringify(command, bigintAsString)));
	} catch {
		return UNSERIALIZABLE_COMMAND_INPUT;
	}
}
