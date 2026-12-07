// ============================================
// logger-operational-alerts.ts - operational alerts as one greppable error line
// ============================================
// Design: Adapter — implements `@kit/core`'s `OperationalAlertPort` on Nest's `Logger`; SRP — one line per alert.

import { Injectable, Logger } from "@nestjs/common";
import type { OperationalAlert, OperationalAlertPort } from "@kit/core";

/**
 * Writes an alert as an `error` log line marked `alert: true`, so on-call alerting can match one field.
 *
 * **How to use:** `{ provide: OPERATIONAL_ALERTS, useExisting: LoggerOperationalAlerts }` beside the class itself.
 * **Where to use:** any service whose alerting reads the log stream (no separate alert transport).
 * **Design:** Adapter (port → logger); LSP — usable wherever an `OperationalAlertPort` is.
 */
@Injectable()
export class LoggerOperationalAlerts implements OperationalAlertPort {
	private readonly _logger: Logger = new Logger("OperationalAlert");

	/**
	 * Logs `alert` as one structured error line: `{ alert: true, event, message, …facts }`.
	 *
	 * **How to use:** called through the port: `alerts.raise({ event, message, facts })`.
	 * **Where to use:** a system command that failed in a way someone must see.
	 * **Design:** SRP — one line, no transport.
	 */
	public raise(alert: OperationalAlert): void {
		this._logger.error({ alert: true, event: alert.event, message: alert.message, ...alert.facts });
	}
}
