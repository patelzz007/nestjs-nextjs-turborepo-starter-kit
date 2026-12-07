import type { CaughtValue } from "@workspace/shared";

import { DomainErrorClassifier, ExceptionMapper, type ExceptionMappingOptions, type MappedError } from "@kit/http";

import { DomainErrorCodeSchema, type DomainErrorCode } from "../../../domain/errors/error-codes";
import { API_FRAMEWORK_CLASSIFIERS } from "../../../infrastructure/errors/exception-mapper";
import { httpStatusForDomainError } from "./domain-error-status.map";

/** The API's domain errors (every context's and every kit's), answered through its one status table. */
export const DOMAIN_ERRORS = new DomainErrorClassifier<DomainErrorCode>({ codeSchema: DomainErrorCodeSchema, statusFor: httpStatusForDomainError });

/** The API's full exception mapper: its domain errors first, then every framework error source. */
export const API_EXCEPTION_MAPPER = new ExceptionMapper([DOMAIN_ERRORS, ...API_FRAMEWORK_CLASSIFIERS]);

/**
 * Any caught value as the API answers it: a known domain error by its code's status, anything else by the framework
 * classifiers (`mapException`'s order).
 *
 * **How to use:** `mapCaughtError(caught, { exposeInternalErrors })`.
 * **Where to use:** the global exception filter, and every recorder that must agree with the response (the inbound
 * webhook failure reader, the auth-flow tracker).
 * **Design:** Facade over `@kit/http`'s mapper composed with the API's own table (OCP: product codes are data).
 */
export function mapCaughtError(caught: CaughtValue, options: ExceptionMappingOptions): MappedError {
	return API_EXCEPTION_MAPPER.map(caught, options);
}
