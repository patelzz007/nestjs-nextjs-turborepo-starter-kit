import type { z } from "zod";

import { DomainError, isServerErrorStatus, STANDARD_ERROR_MESSAGES, standardCodeForStatus, type DomainErrorDetails } from "@kit/core";
import { ApiErrorDetailsSchema, type ApiErrorCode, type ApiErrorDetails, type CaughtValue } from "@kit/core/contracts";

import type { ExceptionClassifier, ExceptionMappingOptions, MappedError } from "./exception-mapper";

/** What a product tells the classifier: which domain-error codes it answers, and the HTTP status of each. */
export interface DomainErrorTable<TCode extends ApiErrorCode> {
	/** The product's domain-error codes (every context's and every kit's it maps). A code outside it is not recognised. */
	readonly codeSchema: z.ZodType<TCode>;
	/** The status that answers each code (a product keeps one reviewable table, one row per code). */
	readonly statusFor: (code: TCode) => number;
}

/** A domain error this product answers: the error and its code, parsed against the product's list. */
export interface KnownDomainError<TCode extends ApiErrorCode> {
	readonly error: DomainError;
	readonly code: TCode;
}

/**
 * The primitive details of a domain error, or undefined when there are none or they do not fit the envelope.
 *
 * **Design:** SRP — one projection, validated by the envelope's own Zod schema (rules/28).
 */
function toApiDetails(details: DomainErrorDetails): ApiErrorDetails | undefined {
	if (Object.keys(details).length === 0) {
		return undefined;
	}
	const parsed = ApiErrorDetailsSchema.safeParse(details);
	return parsed.success ? parsed.data : undefined;
}

/**
 * Maps `@kit/core` `DomainError`s — from the product's contexts and from every kit — through the product's code list
 * and status table. A domain error whose code the product does not list is not recognised (it is answered like any
 * other unexpected exception, so an unmapped code never leaks). A domain error that maps to a 5xx (corrupt aggregate
 * state, a missing seed role) describes internals: outside development it keeps its code but answers with the
 * generic message and no details.
 *
 * **How to use:** `new DomainErrorClassifier({ codeSchema: DomainErrorCodeSchema, statusFor: httpStatusForDomainError })`,
 * first in the product's {@link ExceptionMapper} list.
 * **Where to use:** the API's exception mapping, once.
 * **Design:** Strategy (one error source); OCP — the product's table is data passed in, so new codes never edit the
 * kit; DIP — depends on the product's schema and status function, not on its catalogue.
 */
export class DomainErrorClassifier<TCode extends ApiErrorCode> implements ExceptionClassifier {
	/**
	 * Builds the classifier over the product's table.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** the product's error-mapping module.
	 * **Design:** DIP — the table is injected.
	 */
	public constructor(private readonly _table: DomainErrorTable<TCode>) {}

	/**
	 * The caught value as a domain error with a code this product maps, or null.
	 *
	 * **How to use:** `classifier.known(caught)` when only the code is needed (an audit label).
	 * **Where to use:** error recorders that need the product's code without a full mapping.
	 * **Design:** SRP — recognition only; the code is parsed by the product's Zod schema.
	 */
	public known(caught: CaughtValue): KnownDomainError<TCode> | null {
		if (!(caught instanceof DomainError)) {
			return null;
		}
		const code = this._table.codeSchema.safeParse(caught.code);
		return code.success ? { error: caught, code: code.data } : null;
	}

	/**
	 * The client-safe mapping of a recognised domain error; null for anything else.
	 *
	 * **How to use:** called by {@link ExceptionMapper.map}.
	 * **Where to use:** inside a mapper only.
	 * **Design:** LSP — any `ExceptionClassifier` slot accepts it.
	 */
	public classify(exception: CaughtValue, options: ExceptionMappingOptions): MappedError | null {
		const domain = this.known(exception);
		if (domain === null) {
			return null;
		}
		const httpStatus = this._table.statusFor(domain.code);
		if (isServerErrorStatus(httpStatus) && !options.exposeInternalErrors) {
			return { httpStatus, code: domain.code, message: STANDARD_ERROR_MESSAGES[standardCodeForStatus(httpStatus)], details: undefined };
		}
		return { httpStatus, code: domain.code, message: domain.error.message, details: toApiDetails(domain.error.details) };
	}
}
