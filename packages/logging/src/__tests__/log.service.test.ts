import { ConsoleLogger, Logger } from "@nestjs/common";
import { describe, expect, it, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { z } from "zod";

import type { LogFields, LogFieldsSource } from "../log-options";
import { LogService } from "../log.service";

/** A request context that answers `fields` (or nothing, outside a request). */
function fieldsSource(fields: LogFields | undefined): LogFieldsSource {
	return { logFields: (): LogFields | undefined => fields };
}

/** A Nest `Logger` instance, read for its context (the name it prints under). */
const LoggerContextSchema = z.object({ context: z.string() });

/** One call on a spied `Logger` method: the logger's context and the arguments it was given. */
interface LoggedCall {
	readonly context: string;
	readonly args: readonly (string | undefined)[];
}

type LevelSpy = MockInstance<(message: string, ...rest: (string | undefined)[]) => void>;

/** Every call `spy` saw, with the context of the logger it was made on. */
function callsOf(spy: LevelSpy): LoggedCall[] {
	return spy.mock.calls.map((args, index): LoggedCall => ({ context: LoggerContextSchema.parse(spy.mock.contexts.at(index)).context, args }));
}

/** Spies on one level of every `Logger`, printing nothing. */
function spyOn(level: "log" | "warn" | "error"): LevelSpy {
	return vi.spyOn(Logger.prototype, level).mockImplementation((): void => undefined);
}

describe("LogService", () => {
	let service: LogService;

	beforeEach(() => {
		service = new LogService(fieldsSource(undefined));
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe("info", () => {
		it("logs the message alone, under this service's name by default", () => {
			const spy = spyOn("log");
			service.info("test message");
			expect(callsOf(spy)).toEqual([{ context: "LogService", args: ["test message"] }]);
		});

		it("logs under the context option", () => {
			const spy = spyOn("log");
			service.info("test message", { context: "MyModule" });
			expect(callsOf(spy)).toEqual([{ context: "MyModule", args: ["test message"] }]);
		});

		it("logs with metadata", () => {
			const spy = spyOn("log");
			service.info("test message", { metadata: { userId: "123" } });
			expect(callsOf(spy)).toEqual([{ context: "LogService", args: ['test message | {"userId":"123"}'] }]);
		});

		it("redacts sensitive metadata values whatever the key casing", () => {
			const spy = spyOn("log");
			service.info("login attempt", { metadata: { email: "a@example.com", Password: "hunter2", access_token: "tok", code: "123456", attempts: 2 } });
			expect(callsOf(spy)).toEqual([
				{
					context: "LogService",
					args: ['login attempt | {"email":"a@example.com","Password":"[REDACTED]","access_token":"[REDACTED]","code":"[REDACTED]","attempts":2}'],
				},
			]);
		});

		it("reuses one logger per context", () => {
			const spy = spyOn("log");
			service.info("first", { context: "Repeated" });
			service.info("second", { context: "Repeated" });
			const [first, second] = spy.mock.contexts;
			expect(first).toBe(second);
		});
	});

	describe("warn", () => {
		it("logs a warning message", () => {
			const spy = spyOn("warn");
			service.warn("warning message");
			expect(callsOf(spy)).toEqual([{ context: "LogService", args: ["warning message"] }]);
		});

		it("logs under the context option", () => {
			const spy = spyOn("warn");
			service.warn("warning message", { context: "AuthGuard" });
			expect(callsOf(spy)).toEqual([{ context: "AuthGuard", args: ["warning message"] }]);
		});

		it("prints a trace (a stack) under the message, and keeps the context", () => {
			const spy = spyOn("warn");
			service.warn("request failed", { context: "GlobalExceptionFilter", trace: "Error: boom\n    at handler (users.controller.ts:12:3)" });
			expect(callsOf(spy)).toEqual([{ context: "GlobalExceptionFilter", args: ["request failed\nError: boom\n    at handler (users.controller.ts:12:3)"] }]);
		});
	});

	describe("error", () => {
		it("logs an error message without a stack slot when there is no stack", () => {
			const spy = spyOn("error");
			service.error("error message");
			expect(callsOf(spy)).toEqual([{ context: "LogService", args: ["error message"] }]);
		});

		it("passes the trace in the stack slot", () => {
			const spy = spyOn("error");
			service.error("error message", { trace: "Error stack" });
			expect(callsOf(spy)).toEqual([{ context: "LogService", args: ["error message", "Error stack"] }]);
		});

		it("redacts sensitive metadata on error lines too", () => {
			const spy = spyOn("error");
			service.error("webhook failed", { metadata: { secret: "whsec_123", status: 500 } });
			expect(callsOf(spy)).toEqual([{ context: "LogService", args: ['webhook failed | {"secret":"[REDACTED]","status":500}'] }]);
		});

		it("logs under the context option", () => {
			const spy = spyOn("error");
			service.error("error message", { context: "DatabaseService" });
			expect(callsOf(spy)).toEqual([{ context: "DatabaseService", args: ["error message"] }]);
		});
	});

	describe("what Nest prints (regression: every call used to print a second line holding the context)", () => {
		/** Everything the default console logger wrote to stdout and stderr, one entry per line. */
		function printedLines(run: () => void): string[] {
			const written: string[] = [];
			const capture = (chunk: string | Uint8Array): boolean => {
				written.push(String(chunk));
				return true;
			};
			const stdout = vi.spyOn(process.stdout, "write").mockImplementation(capture);
			const stderr = vi.spyOn(process.stderr, "write").mockImplementation(capture);
			try {
				run();
			} finally {
				stdout.mockRestore();
				stderr.mockRestore();
			}
			return written
				.join("")
				.split("\n")
				.filter((line: string): boolean => line.length > 0);
		}

		it("prints one line per call under the context, never the context or `undefined` as a line of its own", () => {
			Logger.overrideLogger(new ConsoleLogger({ colors: false }));

			const lines = printedLines((): void => {
				service.info("hello", { context: "Orders" });
				service.error("failed");
			});

			expect(lines).toHaveLength(2);
			const [infoLine, errorLine] = lines;
			expect(infoLine).toContain("[Orders] hello");
			expect(errorLine).toContain("[LogService] failed");
			expect(lines.join("\n")).not.toContain("undefined");
		});
	});

	describe("request fields (the product's request context, through LOG_FIELDS_SOURCE)", () => {
		it("stamps the correlation id on every line written inside a request", () => {
			const spy = spyOn("log");

			new LogService(fieldsSource({ correlationId: "corr-log-1" })).info("order created");

			expect(callsOf(spy)).toEqual([{ context: "LogService", args: ['order created | {"correlationId":"corr-log-1"}'] }]);
		});

		it("prints the request fields in the source's order, before the caller's metadata", () => {
			const spy = spyOn("warn");
			const logger = new LogService(fieldsSource({ correlationId: "corr-log-2", userId: "user-7", impersonatorId: "admin-1", tenantId: "org-9" }));

			logger.warn("quota near limit", { metadata: { remaining: 3 } });

			expect(callsOf(spy)).toEqual([
				{ context: "LogService", args: ['quota near limit | {"correlationId":"corr-log-2","userId":"user-7","impersonatorId":"admin-1","tenantId":"org-9","remaining":3}'] },
			]);
		});

		it("lets an explicit userId option override the request's, in place", () => {
			const spy = spyOn("log");

			new LogService(fieldsSource({ correlationId: "corr-log-3", userId: "user-7" })).info("acting for", { userId: "user-8" });

			expect(callsOf(spy)).toEqual([{ context: "LogService", args: ['acting for | {"correlationId":"corr-log-3","userId":"user-8"}'] }]);
		});

		it("prints an explicit userId alone outside a request", () => {
			const spy = spyOn("log");

			service.info("job ran", { userId: "user-9" });

			expect(callsOf(spy)).toEqual([{ context: "LogService", args: ['job ran | {"userId":"user-9"}'] }]);
		});

		it("adds nothing outside a request (boot, cron, workers)", () => {
			const spy = spyOn("log");

			service.info("boot complete");

			expect(callsOf(spy)).toEqual([{ context: "LogService", args: ["boot complete"] }]);
		});
	});
});
