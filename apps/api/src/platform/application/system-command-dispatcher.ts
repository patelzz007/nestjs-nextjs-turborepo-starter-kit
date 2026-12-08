import { Inject, Injectable } from "@nestjs/common";
import { Command, CommandBus } from "@nestjs/cqrs";

import {
	CLOCK,
	COMMAND_AUDIT,
	CORRELATION_SCOPE,
	OPERATIONAL_ALERTS,
	SystemCommandRunner,
	type Clock,
	type CommandAuditPort,
	type CorrelationScopePort,
	type OperationalAlertPort,
	type SystemCommandOrigin,
} from "@kit/core";
import type { SystemActorContext } from "./actor-context";
import { SystemOperationNameSchema, type SystemOperationName } from "./system-operation-names";

/**
 * What a non-request entry point records about the work it runs: a plain value object whose class name and fields
 * become the audit row (`commandName`, `input`), and whose system actor names the operation, tenant and user.
 *
 * Principle: a value object (immutable data, no behaviour); it replaces the NestJS `Command` base class, so a job no
 * longer needs a handler registered on a command bus.
 */
export interface SystemCommand {
	readonly actor: SystemActorContext;
}

/**
 * Runs one system command (job, cron, CLI, bootstrap, consumer) and writes its audit row: the kit's
 * {@link SystemCommandRunner} (correlation id, audit row, alert when the audit write fails), bound to this product's
 * operation catalogue.
 *
 * How to use: `await dispatcher.run(new PurgeThingsCommand(actor), { kind: "cron", name: "purge" }, () => service.purge(actor))`.
 * Where to use: every non-request entry point (decision #27: they all go through here, so every one is audited).
 * Principles: Facade over the kit runner (one call site per entry point); dependency inversion (the clock, audit
 * sink, correlation scope and alerts are injected); open/closed (a new job is a new call, this class does not change).
 *
 * `dispatch` (through the NestJS `CommandBus`) remains only for contexts not yet moved off the bus (architecture
 * simplification, step 6); it is removed with `@nestjs/cqrs`.
 */
@Injectable()
export class SystemCommandDispatcher {
	private readonly runner: SystemCommandRunner<SystemOperationName>;

	/**
	 * @param commandBus - The NestJS command bus, used only by `dispatch` (legacy, removed with step 6).
	 * @param clock - Times the run for the audit row.
	 * @param audit - Where the audit row is written.
	 * @param correlation - Gives the run one correlation id, shared by every transaction it opens.
	 * @param alerts - Raised when a run succeeded but its audit row could not be written.
	 */
	public constructor(
		@Inject(CommandBus) private readonly commandBus: Pick<CommandBus, "execute">,
		@Inject(CLOCK) clock: Clock,
		@Inject(COMMAND_AUDIT) audit: CommandAuditPort,
		@Inject(CORRELATION_SCOPE) correlation: CorrelationScopePort,
		@Inject(OPERATIONAL_ALERTS) alerts: OperationalAlertPort,
	) {
		this.runner = new SystemCommandRunner({ clock, audit, correlation, alerts }, SystemOperationNameSchema);
	}

	/**
	 * Runs `work` as the system command `command` describes: under a fresh correlation id, with its audit row written
	 * afterwards. A failed run rethrows its own error; an audit-write failure only raises an alert.
	 *
	 * @param command - What is being run (its class name and fields are audited).
	 * @param origin - Which entry point runs it (cron, job, CLI, …).
	 * @param work - The use case itself, usually one service method.
	 * @returns What `work` returned.
	 */
	public async run<TResult>(command: SystemCommand, origin: SystemCommandOrigin, work: () => Promise<TResult>): Promise<TResult> {
		return this.runner.run(command, origin, work);
	}

	/**
	 * Legacy: runs a NestJS `Command` through the command bus, audited like {@link run}. Removed once every context
	 * calls its services directly (step 6.23).
	 *
	 * @param command - The command, handled by its registered handler.
	 * @param origin - Which entry point runs it.
	 * @returns The handler's result.
	 */
	public async dispatch<TResult>(command: Command<TResult>, origin: SystemCommandOrigin): Promise<TResult> {
		return this.runner.run(command, origin, async (): Promise<TResult> => this.commandBus.execute(command));
	}
}
