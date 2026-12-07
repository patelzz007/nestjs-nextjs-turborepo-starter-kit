// ============================================
// log.service.ts - structured application logging with request fields and secret redaction
// ============================================
// Wraps NestJS's built-in `Logger` with one consistent interface (info / warn / error with metadata). Every line
// written inside a request carries that request's identifying fields (correlation id, then user, impersonator, tenant
// — whatever the product's `LogFieldsSource` answers), read from the one request context: callers never thread them
// through. Metadata is redacted with `@kit/audit`'s rules before it reaches the line, whatever the key casing.
//
// Design: Facade over Nest's `Logger`; SRP — formatting a line; DIP — request fields through `LOG_FIELDS_SOURCE`;
// secure by default — redaction is not optional.

import { Inject, Injectable, Logger } from "@nestjs/common";
import { redactSecrets } from "@kit/audit";

import { LOG_FIELDS_SOURCE, LogMetadataSchema, LogOptionsSchema, type LogFields, type LogFieldsSource, type LogOptions, type LogOptionsWithTrace } from "./log-options";

/** One printed metadata value. */
type LogPart = string | number | boolean | null;

/**
 * Application-level structured logging service.
 *
 * **How to use:** inject it (`@Inject(LogService) private readonly _log: LogService`) and call
 * `this._log.info("Order created", { context: "Orders", metadata: { orderId } })`.
 * **Where to use:** application and infrastructure services; HTTP access logs belong to the framework's request
 * logger, alerts to an `OperationalAlertPort`.
 * **Design:** Facade (one interface over Nest's `Logger`); DIP — the request fields come from the injected
 * {@link LogFieldsSource}; SRP — the three public methods share one formatter.
 */
@Injectable()
export class LogService {
	/** One Nest `Logger` per context: an instance prints under its own context, and takes only the message. */
	private readonly _loggers = new Map<string, Logger>();
	private readonly _fieldsSource: LogFieldsSource;

	/**
	 * A log service that stamps `fieldsSource`'s fields on every line.
	 *
	 * **How to use:** Nest builds it; tests call `new LogService({ logFields: () => undefined })`.
	 * **Where to use:** once per application (a `@Global()` module provides it).
	 * **Design:** DIP — the source is a port.
	 */
	public constructor(@Inject(LOG_FIELDS_SOURCE) fieldsSource: LogFieldsSource) {
		this._fieldsSource = fieldsSource;
	}

	/**
	 * An information line.
	 *
	 * **How to use:** `log.info("Cache warmed", { metadata: { entries } })`.
	 * **Where to use:** normal events worth keeping.
	 * **Design:** SRP — delegates formatting.
	 */
	public info(message: string, options?: LogOptions): void {
		const parsed = options === undefined ? undefined : LogOptionsSchema.parse(options);
		this.loggerFor(parsed?.context).log(this.formatMessage(message, parsed));
	}

	/**
	 * A warning; with `trace` (a stack), the stack is printed under the message — Nest's `warn` has no stack argument.
	 *
	 * **How to use:** `log.warn("Retrying delivery", { context: "Email", trace: error.stack })`.
	 * **Where to use:** degraded but recovering situations.
	 * **Design:** SRP — splits the trace off before validation, then delegates formatting.
	 */
	public warn(message: string, options?: LogOptionsWithTrace): void {
		const { trace, ...logOptions } = options ?? {};
		const parsed = options === undefined ? undefined : LogOptionsSchema.parse(logOptions);
		const formatted: string = this.formatMessage(message, parsed);
		this.loggerFor(parsed?.context).warn(trace === undefined ? formatted : `${formatted}\n${trace}`);
	}

	/**
	 * An error line, with its stack (`trace`) passed to Nest's `error`.
	 *
	 * **How to use:** `log.error("Webhook failed", { metadata: { status }, trace: error.stack })`.
	 * **Where to use:** failures someone must look at.
	 * **Design:** SRP — `trace` is not part of the strict options schema, so it is split off before validation.
	 */
	public error(message: string, options?: LogOptionsWithTrace): void {
		const { trace, ...logOptions } = options ?? {};
		const parsed = options === undefined ? undefined : LogOptionsSchema.parse(logOptions);
		const logger: Logger = this.loggerFor(parsed?.context);
		const formatted: string = this.formatMessage(message, parsed);
		// Only a real stack goes in the stack slot: an `undefined` one is printed as a line of its own.
		if (trace === undefined) {
			logger.error(formatted);
		} else {
			logger.error(formatted, trace);
		}
	}

	/**
	 * The Nest `Logger` of `context` (this service's name when none is given), created once and reused.
	 *
	 * An instance appends its own context to every call, so the context must be the instance's — passing it as an
	 * argument prints it as a second message line.
	 *
	 * **Design:** Flyweight — one logger per context, shared by every call; SRP — the context rule in one place.
	 */
	private loggerFor(context: string | undefined): Logger {
		const name: string = context ?? LogService.name;
		const existing: Logger | undefined = this._loggers.get(name);
		if (existing !== undefined) {
			return existing;
		}
		const logger = new Logger(name);
		this._loggers.set(name, logger);
		return logger;
	}

	/**
	 * `message`, then ` | ` and one JSON object: the request fields first, an explicit `userId` option over the
	 * request's, then the redacted metadata. The bare message when there is nothing to add.
	 *
	 * **Design:** SRP — the one line format (DRY for the three levels).
	 */
	private formatMessage(message: string, options?: LogOptions): string {
		const requestFields: LogFields | undefined = this._fieldsSource.logFields();
		if (options?.metadata === undefined && options?.userId === undefined && requestFields === undefined) {
			return message;
		}

		const parts: Record<string, LogPart> = { ...requestFields };
		if (options?.userId !== undefined) {
			parts.userId = options.userId;
		}
		if (options?.metadata !== undefined) {
			Object.assign(parts, LogMetadataSchema.parse(redactSecrets(options.metadata)));
		}
		return `${message} | ${JSON.stringify(parts)}`;
	}
}
