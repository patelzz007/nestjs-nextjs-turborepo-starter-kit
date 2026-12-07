import { HttpException, HttpStatus } from "@nestjs/common";
import { z } from "zod";

import { AppError, HTTP_CLIENT_ERROR_MIN_STATUS, isServerErrorStatus, STANDARD_ERROR_MESSAGES, standardCodeForStatus } from "@kit/core";
import {
	ApiErrorCodes,
	ApiErrorCodeSchema,
	ApiValidationIssueSchema,
	isArrayValue,
	isStringPrimitive,
	JsonValueSchema,
	type ApiErrorCode,
	type ApiErrorDetails,
	type ApiValidationIssue,
	type CaughtValue,
	type JsonValue,
} from "@kit/core/contracts";

/** The normalized, client-safe view of any thrown value: what the exception filter serialises. */
export interface MappedError {
	readonly httpStatus: number;
	readonly code: ApiErrorCode;
	readonly message: string;
	readonly details: ApiErrorDetails | undefined;
}

/** How much of an unexpected failure a response may show. */
export interface ExceptionMappingOptions {
	/**
	 * When true (development only) the original message of an UNEXPECTED error is echoed in `details.debug` to speed
	 * up local debugging. Stack traces are never included — they only go to the server log.
	 */
	readonly exposeInternalErrors: boolean;
}

/**
 * One kind of thrown value the API knows how to answer: it recognises its kind and maps it, or says "not mine" (null)
 * so the next classifier tries.
 *
 * **How to use:** implement `classify`; list instances in an {@link ExceptionMapper}, most specific first.
 * **Where to use:** a product adds classifiers for its own error sources (its database client, its domain errors
 * through {@link DomainErrorClassifier}); the kit ships the framework ones.
 * **Design:** Strategy (OCP) — a new error source is a new classifier, the mapper never changes; ISP — one method.
 */
export interface ExceptionClassifier {
	classify(exception: CaughtValue, options: ExceptionMappingOptions): MappedError | null;
}

/** Keys of an HttpException body that are mapped explicitly; everything else is forwarded as details. */
const RESERVED_HTTP_BODY_KEYS: ReadonlySet<string> = new Set<string>(["message", "error", "statusCode", "errors"]);

/**
 * Body of a Nest `HttpException` (`getResponse()` when it is an object):
 * - `new UnauthorizedException({ message, error: "ACCESS_TOKEN_EXPIRED" })`
 * - the ZodValidationPipe's `{ message, errors: [{ path, message, code }], statusCode }`
 * - Nest defaults `{ statusCode, message, error: "Bad Request" }` (message may be a string[])
 */
const HttpExceptionBodySchema = z.looseObject({
	message: z.union([z.string(), z.array(z.string())]).optional(),
	error: z.string().optional(),
	errors: z.array(ApiValidationIssueSchema).optional(),
});

/** A plain `Error` that a framework layer (e.g. the JSON body parser) tagged with a 4xx status. */
const ClientStatusErrorSchema = z.object({
	statusCode: z
		.number()
		.int()
		.min(HTTP_CLIENT_ERROR_MIN_STATUS)
		.max(HttpStatus.INTERNAL_SERVER_ERROR - 1),
});

type HttpExceptionBody = z.output<typeof HttpExceptionBodySchema>;

/**
 * Keeps only the JSON-serialisable extra fields of an HttpException body — anything else is dropped rather than
 * guessed at.
 *
 * **Design:** SRP — filtering only; pure.
 */
function collectExtraDetails(body: HttpExceptionBody): Record<string, JsonValue> {
	const extras: Record<string, JsonValue> = {};
	for (const [key, value] of Object.entries(body)) {
		if (RESERVED_HTTP_BODY_KEYS.has(key)) {
			continue;
		}
		const parsed = JsonValueSchema.safeParse(value);
		if (parsed.success) {
			extras[key] = parsed.data;
		}
	}
	return extras;
}

/**
 * Validation issues as the envelope's `details.issues` JSON.
 *
 * **Design:** SRP — one projection; pure.
 */
function toIssueDetails(issues: readonly ApiValidationIssue[]): JsonValue {
	return issues.map((issue: ApiValidationIssue): JsonValue => ({ path: issue.path, message: issue.message, code: issue.code }));
}

/**
 * The details, or undefined when there are none (the envelope then omits the key).
 *
 * **Design:** SRP — one normalisation; pure.
 */
function nonEmptyDetails(details: Record<string, JsonValue>): ApiErrorDetails | undefined {
	return Object.keys(details).length === 0 ? undefined : details;
}

/**
 * 4xx messages are authored for the client and pass through. 5xx messages pass through only outside production-like
 * environments: an `InternalServerErrorException` message is written by a developer but may still describe
 * internals, so production gets the generic message instead.
 *
 * **Design:** SRP — the one place an HTTP exception's message is made client-safe.
 */
function finalizeHttpMessage(httpStatus: number, code: ApiErrorCode, message: string, details: ApiErrorDetails | undefined, options: ExceptionMappingOptions): MappedError {
	const standardCode = standardCodeForStatus(httpStatus);
	if (isServerErrorStatus(httpStatus) && !options.exposeInternalErrors) {
		return { httpStatus, code, message: STANDARD_ERROR_MESSAGES[standardCode], details: undefined };
	}
	return { httpStatus, code, message: message.length > 0 ? message : STANDARD_ERROR_MESSAGES[standardCode], details };
}

/**
 * Maps an `AppError`: already client-safe by contract, so its status, code, message and details pass through.
 *
 * **How to use:** `new AppErrorClassifier()` in an {@link ExceptionMapper}'s list.
 * **Where to use:** every API that throws `@kit/core`'s `AppError` subclasses.
 * **Design:** Strategy — one error source; Polymorphism — implements {@link ExceptionClassifier}.
 */
export class AppErrorClassifier implements ExceptionClassifier {
	/**
	 * The error's own status, code, message and details; null for anything else.
	 *
	 * **How to use:** called by {@link ExceptionMapper.map}.
	 * **Where to use:** inside a mapper only.
	 * **Design:** LSP — any `ExceptionClassifier` slot accepts it.
	 */
	public classify(exception: CaughtValue): MappedError | null {
		return exception instanceof AppError ? { httpStatus: exception.httpStatus, code: exception.code, message: exception.message, details: exception.details } : null;
	}
}

/**
 * Maps a Nest `HttpException` (guards, pipes, the Zod validation pipe, Fastify errors Nest re-wraps): its status; a
 * known API code from its body's `error` or the status's standard code; validation issues as `details.issues`; the
 * body's other JSON fields as details; 5xx messages hidden outside development.
 *
 * **How to use:** `new HttpExceptionClassifier()` in an {@link ExceptionMapper}'s list.
 * **Where to use:** every NestJS API.
 * **Design:** Strategy — one error source; SRP — the body parsing lives here only.
 */
export class HttpExceptionClassifier implements ExceptionClassifier {
	/**
	 * The mapped HTTP exception; null for anything else.
	 *
	 * **How to use:** called by {@link ExceptionMapper.map}.
	 * **Where to use:** inside a mapper only.
	 * **Design:** LSP — any `ExceptionClassifier` slot accepts it.
	 */
	public classify(exception: CaughtValue, options: ExceptionMappingOptions): MappedError | null {
		if (!(exception instanceof HttpException)) {
			return null;
		}
		const httpStatus: number = exception.getStatus();
		const fallbackCode: ApiErrorCode = standardCodeForStatus(httpStatus);
		const response: string | object = exception.getResponse();

		if (isStringPrimitive(response)) {
			return finalizeHttpMessage(httpStatus, fallbackCode, response, undefined, options);
		}

		const body = HttpExceptionBodySchema.safeParse(response);
		if (!body.success) {
			return finalizeHttpMessage(httpStatus, fallbackCode, exception.message, undefined, options);
		}

		const details: Record<string, JsonValue> = collectExtraDetails(body.data);
		const domainCode = ApiErrorCodeSchema.safeParse(body.data.error);
		let code: ApiErrorCode = domainCode.success ? domainCode.data : fallbackCode;
		let message: string = isStringPrimitive(body.data.message) ? body.data.message : exception.message;

		if (body.data.errors !== undefined) {
			details.issues = toIssueDetails(body.data.errors);
			code = domainCode.success ? domainCode.data : ApiErrorCodes.VALIDATION_ERROR;
		} else if (isArrayValue(body.data.message)) {
			// Nest's built-in pipes report a list of messages without paths.
			details.issues = toIssueDetails(body.data.message.map((issueMessage: string): ApiValidationIssue => ({ path: "root", message: issueMessage, code: "invalid" })));
			code = domainCode.success ? domainCode.data : ApiErrorCodes.VALIDATION_ERROR;
			message = STANDARD_ERROR_MESSAGES.VALIDATION_ERROR;
		}

		return finalizeHttpMessage(httpStatus, code, message, nonEmptyDetails(details), options);
	}
}

/**
 * Maps a plain `Error` that a framework layer tagged with a 4xx `statusCode` (a malformed JSON body, …) to that
 * status with its standard code and message.
 *
 * **How to use:** `new ClientStatusErrorClassifier()`, last before the fallback.
 * **Where to use:** every Fastify-based API.
 * **Design:** Strategy — one error source; the 4xx range is validated by a Zod schema (rules/28).
 */
export class ClientStatusErrorClassifier implements ExceptionClassifier {
	/**
	 * The tagged status's standard answer; null for anything else (a 5xx tag is not trusted: it maps as unexpected).
	 *
	 * **How to use:** called by {@link ExceptionMapper.map}.
	 * **Where to use:** inside a mapper only.
	 * **Design:** LSP — any `ExceptionClassifier` slot accepts it.
	 */
	public classify(exception: CaughtValue): MappedError | null {
		if (!(exception instanceof Error)) {
			return null;
		}
		const tagged = ClientStatusErrorSchema.safeParse(exception);
		if (!tagged.success) {
			return null;
		}
		const code = standardCodeForStatus(tagged.data.statusCode);
		return { httpStatus: tagged.data.statusCode, code, message: STANDARD_ERROR_MESSAGES[code], details: undefined };
	}
}

/**
 * Normalises ANY thrown value into the client-safe shape the exception filter serialises: the first classifier that
 * recognises the value maps it; anything none recognises is a 500 `INTERNAL_ERROR` with the generic message (and, in
 * development, its name and message under `details.debug`).
 *
 * **How to use:** `new ExceptionMapper([domainErrors, new AppErrorClassifier(), new HttpExceptionClassifier(),
 * prismaErrors, new ClientStatusErrorClassifier()])`, then `mapper.map(caught, { exposeInternalErrors })`.
 * **Where to use:** the exception filter, and anywhere else that must answer an error the same way (an error recorded
 * outside a request).
 * **Design:** Chain of Responsibility over Strategies (OCP — new error sources are new classifiers); Encapsulation —
 * the classifier list is fixed at construction.
 */
export class ExceptionMapper {
	/**
	 * Builds the mapper over its classifiers, tried in the given order.
	 *
	 * **How to use:** most specific classifiers first.
	 * **Where to use:** once per application (a module-level constant or a provider).
	 * **Design:** DIP — depends on the {@link ExceptionClassifier} abstraction only.
	 */
	public constructor(private readonly _classifiers: readonly ExceptionClassifier[]) {}

	/**
	 * The mapped error for any caught value.
	 *
	 * **How to use:** `mapper.map(caught, { exposeInternalErrors: isDevelopment })`.
	 * **Where to use:** the exception filter; error recorders that must agree with it.
	 * **Design:** SRP — dispatch and the fallback only; the mapping rules live in the classifiers.
	 */
	public map(exception: CaughtValue, options: ExceptionMappingOptions): MappedError {
		for (const classifier of this._classifiers) {
			const mapped = classifier.classify(exception, options);
			if (mapped !== null) {
				return mapped;
			}
		}
		return ExceptionMapper.unexpected(exception, options);
	}

	/**
	 * The answer to a value no classifier recognises: 500 `INTERNAL_ERROR`, the generic message, and in development the
	 * error's name and message under `details.debug` (never its stack).
	 *
	 * **How to use:** `ExceptionMapper.unexpected(caught, options)` from a classifier that recognises a value but
	 * cannot map it (a database error with an unknown code).
	 * **Where to use:** classifiers and the mapper's fallback.
	 * **Design:** SRP / DRY — one definition of "unexpected", shared by every classifier.
	 */
	public static unexpected(exception: CaughtValue, options: ExceptionMappingOptions): MappedError {
		const details: ApiErrorDetails | undefined =
			options.exposeInternalErrors && exception instanceof Error ? { debug: { name: exception.name, message: exception.message } } : undefined;
		return {
			httpStatus: HttpStatus.INTERNAL_SERVER_ERROR,
			code: ApiErrorCodes.INTERNAL_ERROR,
			message: STANDARD_ERROR_MESSAGES.INTERNAL_ERROR,
			details,
		};
	}
}
