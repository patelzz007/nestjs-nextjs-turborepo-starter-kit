import { Module } from "@nestjs/common";

import { CLOCK, COMMAND_AUDIT, CORRELATION_SCOPE } from "@kit/core";
import { OperationalAlertsLogModule } from "@kit/logging";
import { SystemCommandDispatcher } from "../application/system-command-dispatcher";
import { AuditLogModule } from "./audit/audit-log.module";
import { AuditTrailCommandAudit } from "./audit/audit-trail-command-audit";
import { AsyncLocalCorrelationScope } from "@kit/core/node";
import { RequestContextService } from "./context/request-context";
import { SystemClock } from "./system-clock";

/**
 * The system-command dispatcher and its ports. `CommandBus` comes from the one
 * global `CqrsModule.forRoot()` in `AppModule`: importing the static
 * `CqrsModule` here would create a second bus (review finding 5).
 */
@Module({
	// `OperationalAlertsLogModule` (`@kit/logging`) provides OPERATIONAL_ALERTS as a log line; re-exported below.
	imports: [AuditLogModule, OperationalAlertsLogModule],
	providers: [
		SystemClock,
		{ provide: CLOCK, useExisting: SystemClock },
		AuditTrailCommandAudit,
		{ provide: COMMAND_AUDIT, useExisting: AuditTrailCommandAudit },
		// `@kit/core/node`'s scope is framework-free (no decorators): Nest builds it over the request context.
		{
			provide: CORRELATION_SCOPE,
			useFactory: (requestContext: RequestContextService): AsyncLocalCorrelationScope => new AsyncLocalCorrelationScope(requestContext),
			inject: [RequestContextService],
		},
		SystemCommandDispatcher,
	],
	exports: [SystemCommandDispatcher, CLOCK, OperationalAlertsLogModule],
})
export class SystemCommandModule {}
