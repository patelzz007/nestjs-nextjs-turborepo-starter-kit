import { caughtValueMessage, JsonRecordSchema, ResendLikeErrorSchema, type CaughtValue, type ResendLikeError } from "@workspace/shared";

/** The `{ code?, message? }` detail of a Resend-like rejection object, or null for any other value. */
function resendLikeDetail(value: CaughtValue): ResendLikeError | null {
	const objectValue = JsonRecordSchema.safeParse(value);
	if (!objectValue.success) {
		return null;
	}
	const detail = ResendLikeErrorSchema.safeParse(objectValue.data);
	return detail.success ? detail.data : null;
}

/** Normalizes a caught value into an `Error` for logging and rethrow. */
export function normalizeCaughtError(value: CaughtValue): Error {
	if (value instanceof Error) {
		return value;
	}
	const detail = resendLikeDetail(value);
	if (detail !== null) {
		return new Error(detail.message ?? "Operation failed");
	}
	return new Error(caughtValueMessage(value));
}

/** Reads an optional string `code` from a caught Resend-like rejection object. */
export function readCaughtErrorCode(value: CaughtValue): string | undefined {
	return resendLikeDetail(value)?.code;
}

/** Reads a message from a caught value. */
export function readCaughtErrorMessage(value: CaughtValue): string {
	return resendLikeDetail(value)?.message ?? caughtValueMessage(value);
}

export type { CaughtValue };
