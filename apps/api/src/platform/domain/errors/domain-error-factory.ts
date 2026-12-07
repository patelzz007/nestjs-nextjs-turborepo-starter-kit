// ============================================
// platform/domain/errors/domain-error-factory.ts — one-line domain errors with a fixed code and message (plan A-10)
// ============================================
// About 170 of the API's domain errors were the same eight lines each: a class, a `code` field, a no-argument
// constructor passing one fixed message. They are now one line each:
//
//     export class WeakPasswordError extends domainError(IDENTITY_ERROR_CODES.validation, "The password does not meet the password policy") {}
//
// Errors that take arguments (a message built from values, or details) stay hand-written subclasses of `DomainError`.
//
// Design (OOP / SOLID):
// - Factory Method: `domainError` builds the base class; each error is still its OWN named class, so `instanceof`,
//   `error.name` (the kit sets it from `new.target`), the code and the message are exactly what they were.
// - DRY / SRP: the shape of a fixed-message error is written once; each catalogue only lists codes and messages.
// - LSP: every made class is a `DomainError` with a public no-argument constructor, usable wherever one was.

import type { ErrorCode } from "./error-codes";
import { DomainError } from "./domain-error";

/**
 * A domain error class whose instances always carry the same code and message. `TCode` keeps the code's literal type
 * (`"REWARD_NOT_FOUND"`, not just `ErrorCode`), so code that narrows on `error.code` keeps narrowing.
 */
export type FixedDomainErrorClass<TCode extends ErrorCode> = new () => DomainError & { readonly code: TCode };

/**
 * Makes the base class of a domain error that always has `code` and `message`.
 *
 * **What it does:** returns a concrete `DomainError` subclass whose constructor takes no arguments and passes the
 * fixed message; `code` is the fixed code. Extending it gives the error its own name.
 * **How to use:** `export class XError extends domainError(CODES.x, "Client-safe message") {}` — always EXTEND it
 * (never `export const XError = domainError(…)`), so the error has its own class name and `instanceof` identity.
 * **Where to use:** the `*.errors.ts` catalogues of every bounded context, for errors without arguments.
 * **Design:** Factory Method over the product's `DomainError` (see the file header).
 */
export function domainError<TCode extends ErrorCode>(code: TCode, message: string): FixedDomainErrorClass<TCode> {
	class FixedMessageDomainError extends DomainError {
		public readonly code: TCode = code;

		public constructor() {
			super(message);
		}
	}
	return FixedMessageDomainError;
}
