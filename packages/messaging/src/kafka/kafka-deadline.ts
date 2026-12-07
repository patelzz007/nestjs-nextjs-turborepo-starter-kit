/**
 * A Kafka call that did not settle within the time it was given.
 *
 * **How to use:** catch it to tell a timeout from a broker refusal.
 * **Where to use:** thrown by {@link withKafkaDeadline}.
 * **Design:** a typed error carrying the operation and its budget (Liskov: narrowable with `instanceof`).
 */
export class KafkaDeadlineExceededError extends Error {
	public readonly operation: string;
	public readonly timeoutMs: number;

	/**
	 * Names the operation and the budget it exceeded.
	 *
	 * **How to use:** thrown by {@link withKafkaDeadline}; never constructed by callers.
	 * **Where to use:** deadline handling only.
	 * **Design:** typed error constructor.
	 */
	public constructor(operation: string, timeoutMs: number) {
		super(`${operation} did not complete within ${String(timeoutMs)} ms`);
		this.name = "KafkaDeadlineExceededError";
		this.operation = operation;
		this.timeoutMs = timeoutMs;
	}
}

/**
 * Settles with `work`, or rejects with {@link KafkaDeadlineExceededError} once
 * `timeoutMs` passes first. The client's own request timeout applies per
 * attempt and multiplies with its retries; this bounds the whole call. The
 * timer never outlives the call, and never keeps the process alive.
 *
 * **How to use:** `await withKafkaDeadline(producer.send(…), "Kafka publish to x", deliveryTimeoutMs)`.
 * **Where to use:** every Kafka call whose total time must be bounded.
 * **Design:** Decorator over a promise (adds a deadline without changing the call).
 */
export function withKafkaDeadline<T>(work: Promise<T>, operation: string, timeoutMs: number): Promise<T> {
	return new Promise<T>((resolve, reject): void => {
		const timer = setTimeout((): void => {
			reject(new KafkaDeadlineExceededError(operation, timeoutMs));
		}, timeoutMs);
		timer.unref();
		work
			.then((value: T): void => {
				clearTimeout(timer);
				resolve(value);
			})
			.catch((error: unknown): void => {
				clearTimeout(timer);
				reject(error instanceof Error ? error : new Error(String(error)));
			});
	});
}
