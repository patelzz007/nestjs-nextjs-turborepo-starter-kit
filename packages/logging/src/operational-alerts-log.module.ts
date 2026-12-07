// ============================================
// operational-alerts-log.module.ts - the kernel's OPERATIONAL_ALERTS port as a log line
// ============================================
// Design: ISP — alerts alone, so a module that only raises alerts imports nothing else; Adapter registration (port
// token → logger class).

import { Module } from "@nestjs/common";
import { OPERATIONAL_ALERTS } from "@kit/core";

import { LoggerOperationalAlerts } from "./logger-operational-alerts";

/**
 * Provides `@kit/core`'s `OPERATIONAL_ALERTS` port as {@link LoggerOperationalAlerts}.
 *
 * **How to use:** `imports: [OperationalAlertsLogModule]`, then `@Inject(OPERATIONAL_ALERTS) alerts: OperationalAlertPort`.
 * **Where to use:** the module that runs system commands (or anything else that raises alerts).
 * **Design:** ISP and Adapter registration, as in the file header.
 */
@Module({
	providers: [LoggerOperationalAlerts, { provide: OPERATIONAL_ALERTS, useExisting: LoggerOperationalAlerts }],
	exports: [OPERATIONAL_ALERTS],
})
export class OperationalAlertsLogModule {}
