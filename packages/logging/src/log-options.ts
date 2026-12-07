// ============================================
// log-options.ts - what a caller may attach to a log line, and where request fields come from
// ============================================
// Design: SRP — the vocabulary of a log call; DIP — the request's identifying fields come through a port, so the kit
// never knows the product's request context; validation at the boundary (R7) — options are parsed, never trusted.

import { z } from "zod";

/** Structured metadata on a log line: flat scalars only, so every line stays one parseable JSON object. */
export const LogMetadataSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]));

/** Metadata on a log line — see {@link LogMetadataSchema}. */
export type LogMetadata = z.output<typeof LogMetadataSchema>;

/** Options of a log call: the logger context (module name), an explicit user id, structured metadata. */
export const LogOptionsSchema = z
	.object({
		context: z.string().optional(),
		userId: z.string().optional(),
		metadata: LogMetadataSchema.optional(),
	})
	.strict();

/** Options of a log call — see {@link LogOptionsSchema}. */
export type LogOptions = z.output<typeof LogOptionsSchema>;

/** Options of a warning or an error: {@link LogOptions} plus a stack trace printed under the message. */
export type LogOptionsWithTrace = LogOptions & { readonly trace?: string | undefined };

/**
 * The fields that identify the work a line was written for (a request's correlation id, user, tenant), in the order
 * they are printed; `undefined` outside any request.
 */
export type LogFields = Readonly<Record<string, string>>;

/** Where the current request's {@link LogFields} come from — the product's request context implements it. */
export interface LogFieldsSource {
	logFields(): LogFields | undefined;
}

/** DI token of the {@link LogFieldsSource} the {@link LogService} reads. */
export const LOG_FIELDS_SOURCE = Symbol("LOG_FIELDS_SOURCE");
