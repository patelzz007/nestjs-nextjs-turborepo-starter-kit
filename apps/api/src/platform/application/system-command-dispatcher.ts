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
import { SystemOperationNameSchema, type SystemOperationName } from "./system-operation-names";

/**
 * Runs one system command (job, cron, CLI, bootstrap, consumer) through the command bus and writes its audit
 * row: the kit's {@link SystemCommandRunner} over NestJS's `CommandBus`, bound to this product's operation catalogue.
 */
@Injectable()
export class SystemCommandDispatcher {
	private readonly runner: SystemCommandRunner<SystemOperationName>;

	public constructor(
		@Inject(CommandBus) private readonly commandBus: Pick<CommandBus, "execute">,
		@Inject(CLOCK) clock: Clock,
		@Inject(COMMAND_AUDIT) audit: CommandAuditPort,
		@Inject(CORRELATION_SCOPE) correlation: CorrelationScopePort,
		@Inject(OPERATIONAL_ALERTS) alerts: OperationalAlertPort,
	) {
		this.runner = new SystemCommandRunner({ clock, audit, correlation, alerts }, SystemOperationNameSchema);
	}

	public async dispatch<TResult>(command: Command<TResult>, origin: SystemCommandOrigin): Promise<TResult> {
		return this.runner.run(command, origin, async (): Promise<TResult> => this.commandBus.execute(command));
	}
}
