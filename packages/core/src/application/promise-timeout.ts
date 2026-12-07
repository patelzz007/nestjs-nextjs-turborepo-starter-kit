// ============================================
// application/promise-timeout.ts - the losing branch of a `Promise.race` timeout
// ============================================
// Design: SRP — one timer that rejects; the caller races it, so the timed work itself is untouched.

/**
 * A promise that rejects with `error` after `ms` milliseconds (and never resolves).
 *
 * **How to use:** `await Promise.race([send(), rejectAfter<Receipt>(timeoutMs, new EmailTimeoutError())]);`.
 * **Where to use:** bounding a vendor call that has no timeout option of its own.
 * **Design:** SRP — the timeout only; OCP — the caller chooses the error type, so each context keeps its own.
 */
export function rejectAfter<T>(ms: number, error: Error): Promise<T> {
	return new Promise<T>((_resolve, reject): void => {
		setTimeout((): void => {
			reject(error);
		}, ms);
	});
}
