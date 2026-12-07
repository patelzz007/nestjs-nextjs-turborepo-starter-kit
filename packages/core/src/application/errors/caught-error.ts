// ============================================
// application/errors/caught-error.ts - any caught value as an `Error`, a code and a message
// ============================================
// A `catch` clause can hold anything: an `Error`, a vendor SDK's plain `{ code, message }` rejection object (Resend,
// many REST SDKs), a string, `undefined`. These readers turn it into what logs and rethrows need, without a cast.
//
// Design: SRP — reading caught values only; OCP — a new vendor shape that follows `{ code?, message? }` needs no change.

import { z } from "zod";

import { caughtValueMessage, type CaughtValue } from "../../contracts/caught-value";
import { JsonRecordSchema } from "../../contracts/json";

/** The `{ code?, message? }` object many SDKs reject with instead of an `Error` (nothing else on it). */
export const CodedErrorObjectSchema = z
	.object({
		code: z.string().optional(),
		message: z.string().optional(),
	})
	.strict();

/** A rejection object of {@link CodedErrorObjectSchema}'s shape. */
export type CodedErrorObject = z.output<typeof CodedErrorObjectSchema>;

/** The message of a coded rejection object that carries none. */
export const CODED_ERROR_FALLBACK_MESSAGE = "Operation failed";

/**
 * The `{ code?, message? }` detail of a coded rejection object, or `null` for any other value.
 *
 * **Design:** SRP — the one recognition rule the three readers share (DRY).
 */
function codedErrorDetail(value: CaughtValue): CodedErrorObject | null {
	const objectValue = JsonRecordSchema.safeParse(value);
	if (!objectValue.success) {
		return null;
	}
	const detail = CodedErrorObjectSchema.safeParse(objectValue.data);
	return detail.success ? detail.data : null;
}

/**
 * Normalizes a caught value into an `Error` for logging and rethrow: an `Error` as it is, a coded object by its message,
 * anything else by its readable text.
 *
 * **How to use:** `catch (error) { throw normalizeCaughtError(CaughtValueSchema.parse(error)); }`.
 * **Where to use:** wherever a vendor call may reject with something that is not an `Error`.
 * **Design:** SRP — one conversion; LSP — always answers a real `Error`.
 */
export function normalizeCaughtError(value: CaughtValue): Error {
	if (value instanceof Error) {
		return value;
	}
	const detail = codedErrorDetail(value);
	if (detail !== null) {
		return new Error(detail.message ?? CODED_ERROR_FALLBACK_MESSAGE);
	}
	return new Error(caughtValueMessage(value));
}

/**
 * The string `code` of a coded rejection object, or `undefined`.
 *
 * **How to use:** `if (readCaughtErrorCode(value) === "rate_limit_exceeded") retryLater();`.
 * **Where to use:** branching on a vendor's error code.
 * **Design:** SRP — reads one field, never guesses.
 */
export function readCaughtErrorCode(value: CaughtValue): string | undefined {
	return codedErrorDetail(value)?.code;
}

/**
 * The message of a caught value: a coded object's message, else the value's readable text.
 *
 * **How to use:** `logger.warn({ reason: readCaughtErrorMessage(value) })`.
 * **Where to use:** log fields and user-facing fallbacks.
 * **Design:** SRP — reads the message, never throws.
 */
export function readCaughtErrorMessage(value: CaughtValue): string {
	return codedErrorDetail(value)?.message ?? caughtValueMessage(value);
}
