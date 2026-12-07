import { z } from "zod";

/**
 * Valid log levels supported by the logging system (the API's `LOG_LEVEL`).
 *
 * The options of a log call (`LogOptionsSchema`, `LogMetadataSchema`) are `@kit/logging`'s (plan 8-9d).
 */
export const LogLevelSchema = z.enum(["debug", "info", "warn", "error"]);

export type LogLevel = z.output<typeof LogLevelSchema>;
