import { HttpStatus } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ApiErrorCodes, type CaughtValue } from "@workspace/shared";

import { STANDARD_ERROR_MESSAGES } from "@kit/core";
import { ExceptionMapper, type ExceptionClassifier, type ExceptionMappingOptions, type MappedError } from "@kit/http";

/** Prisma: unique constraint violated. */
const PRISMA_UNIQUE_CONSTRAINT_VIOLATION = "P2002";
/** Prisma: record required by the operation was not found. */
const PRISMA_RECORD_NOT_FOUND = "P2025";

/** Message for Prisma unique-constraint violations (no column/constraint names leak). */
const DUPLICATE_RESOURCE_MESSAGE = "A resource with the same unique value already exists.";

/**
 * Maps the API's database client errors: a unique-constraint violation (P2002) is 409 CONFLICT, a missing record
 * (P2025) is 404 NOT_FOUND, any other known Prisma error is an unexpected 500, and an unreachable database (an
 * initialisation error) is 503 SERVICE_UNAVAILABLE. No column or constraint name reaches the client.
 *
 * **How to use:** one instance in the API's exception mapper (`API_FRAMEWORK_CLASSIFIERS`).
 * **Where to use:** the API only — the generated Prisma client is the application's (packages plan R3), so this
 * classifier is the one error source that cannot live in `@kit/http`.
 * **Design:** Strategy — implements `@kit/http`'s `ExceptionClassifier` (OCP: the kit's mapper is extended, not
 * edited); SRP — Prisma's error vocabulary lives here only.
 */
export class PrismaExceptionClassifier implements ExceptionClassifier {
	/**
	 * The mapped Prisma error; null for anything else.
	 *
	 * **How to use:** called by `ExceptionMapper.map`.
	 * **Where to use:** inside the API's mapper only.
	 * **Design:** LSP — any `ExceptionClassifier` slot accepts it.
	 */
	public classify(exception: CaughtValue, options: ExceptionMappingOptions): MappedError | null {
		if (exception instanceof Prisma.PrismaClientKnownRequestError) {
			return PrismaExceptionClassifier.knownError(exception) ?? ExceptionMapper.unexpected(exception, options);
		}
		if (exception instanceof Prisma.PrismaClientInitializationError) {
			return {
				httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
				code: ApiErrorCodes.SERVICE_UNAVAILABLE,
				message: STANDARD_ERROR_MESSAGES.SERVICE_UNAVAILABLE,
				details: undefined,
			};
		}
		return null;
	}

	/**
	 * The two known request errors the API answers on purpose; null for any other code.
	 *
	 * **Design:** SRP — one code table; OCP — a new code is a new branch here only.
	 */
	private static knownError(exception: Prisma.PrismaClientKnownRequestError): MappedError | null {
		if (exception.code === PRISMA_UNIQUE_CONSTRAINT_VIOLATION) {
			return { httpStatus: HttpStatus.CONFLICT, code: ApiErrorCodes.CONFLICT, message: DUPLICATE_RESOURCE_MESSAGE, details: undefined };
		}
		if (exception.code === PRISMA_RECORD_NOT_FOUND) {
			return { httpStatus: HttpStatus.NOT_FOUND, code: ApiErrorCodes.NOT_FOUND, message: STANDARD_ERROR_MESSAGES.NOT_FOUND, details: undefined };
		}
		return null;
	}
}
