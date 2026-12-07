import type { CaughtValue } from "@workspace/shared";

import {
	AppErrorClassifier,
	ClientStatusErrorClassifier,
	ExceptionMapper,
	HttpExceptionClassifier,
	type ExceptionClassifier,
	type ExceptionMappingOptions,
	type MappedError,
} from "@kit/http";

import { PrismaExceptionClassifier } from "./prisma-exception.classifier";

/**
 * The API's classifiers for every error source that is not a domain error, in the order the API has always mapped
 * them: `AppError`, Nest `HttpException`, Prisma, a framework-tagged 4xx. (Domain errors come first in the full
 * mapper, `mapCaughtError`.)
 */
export const API_FRAMEWORK_CLASSIFIERS: readonly ExceptionClassifier[] = [
	new AppErrorClassifier(),
	new HttpExceptionClassifier(),
	new PrismaExceptionClassifier(),
	new ClientStatusErrorClassifier(),
];

/** The mapper over {@link API_FRAMEWORK_CLASSIFIERS}. */
const FRAMEWORK_EXCEPTION_MAPPER = new ExceptionMapper(API_FRAMEWORK_CLASSIFIERS);

/**
 * Normalises any thrown value that is not a domain error into the client-safe shape the global exception filter
 * serialises (mapping order: `AppError`, `HttpException`, Prisma known errors, Prisma initialisation errors, a
 * framework-tagged 4xx, then a generic 500).
 *
 * **How to use:** `mapException(caught, { exposeInternalErrors: false })`.
 * **Where to use:** code that answers a failure the filter never sees (the API docs gate); everything else uses
 * `mapCaughtError`, which also maps domain errors.
 * **Design:** Facade — one function over `@kit/http`'s mapper and the API's classifier list (DIP: the kit owns the
 * mechanism, the API only composes it).
 */
export function mapException(exception: CaughtValue, options: ExceptionMappingOptions): MappedError {
	return FRAMEWORK_EXCEPTION_MAPPER.map(exception, options);
}
