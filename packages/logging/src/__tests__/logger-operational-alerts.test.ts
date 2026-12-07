import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoggerOperationalAlerts } from "../logger-operational-alerts";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("LoggerOperationalAlerts", () => {
	it("raises an operational alert as one error log line marked alert: true, with its facts flattened in", () => {
		const error = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);

		new LoggerOperationalAlerts().raise({ event: "outbox.stuck", message: "The outbox is stuck", facts: { rows: 3 } });

		expect(error).toHaveBeenCalledWith({ alert: true, event: "outbox.stuck", message: "The outbox is stuck", rows: 3 });
	});
});
