import { z } from "zod";

import type { KafkaLogContext, KafkaLogSink } from "./kafka-client-config";

/** Default aggregation window: one line per distinct client diagnostic per minute, plus its repeat count. */
export const DEFAULT_KAFKA_LOG_AGGREGATION_WINDOW_MS = 60_000;

/**
 * Upper bound on distinct diagnostics aggregated at once. Past it a line is
 * forwarded as-is (never dropped), so a flood of unique messages cannot grow
 * the tracking map without bound.
 */
export const MAX_AGGREGATED_KAFKA_LOG_KEYS = 256;

const KafkaLogAggregationOptionsSchema = z.object({
	/** Length of one aggregation window, in ms (≥ 1 s). */
	windowMs: z.number().int().min(1_000),
	/** Distinct diagnostics tracked at once. */
	maxTrackedKeys: z.number().int().positive(),
});

/** Options of {@link AggregatingKafkaLogSink}. */
export type KafkaLogAggregationOptions = z.input<typeof KafkaLogAggregationOptionsSchema>;

type KafkaLogLevel = keyof KafkaLogSink;

interface PendingRepeats {
	readonly level: KafkaLogLevel;
	readonly message: string;
	readonly context: KafkaLogContext;
	count: number;
	readonly timer: NodeJS.Timeout;
}

/**
 * Identity of a diagnostic: level + client + client event + message (which names the broker).
 *
 * **How to use:** `kafkaLogKey("warn", message, context)`.
 * **Where to use:** grouping repeated diagnostics.
 * **Design:** pure function.
 */
export function kafkaLogKey(level: KafkaLogLevel, message: string, context: KafkaLogContext): string {
	return JSON.stringify([level, context.namespace, context.clientEvent, message]);
}

/**
 * Sink decorator that collapses the client's retry storms (a broker that is
 * down fails the same way on every reconnect attempt) into:
 *
 * 1. the FIRST occurrence, forwarded immediately and unchanged; then
 * 2. at the end of the window, ONE line with the same level, message and
 *    context plus `repeats: { count, windowMs }` — only if it repeated.
 *
 * Nothing is dropped: every suppressed line is accounted for in a count, and
 * {@link dispose} flushes the pending counts (call it when the client shuts
 * down). Timers are unref'd, so aggregation never keeps the process alive.
 *
 * **How to use:** `observeKafkaClient(client, new AggregatingKafkaLogSink(sink), "producer")`; `dispose()` on shutdown.
 * **Where to use:** wrapping any Kafka client's log sink.
 * **Design:** Decorator over {@link KafkaLogSink} (Liskov: it is a sink); bounded state (`maxTrackedKeys`).
 */
export class AggregatingKafkaLogSink implements KafkaLogSink {
	private readonly _windowMs: number;
	private readonly _maxTrackedKeys: number;
	private readonly _pending: Map<string, PendingRepeats> = new Map<string, PendingRepeats>();
	private readonly _inner: KafkaLogSink;

	/**
	 * Wraps `inner`, validating the window and the key bound.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** wherever a client's sink is created.
	 * **Design:** constructor injection of the decorated sink.
	 */
	public constructor(
		inner: KafkaLogSink,
		options: KafkaLogAggregationOptions = { windowMs: DEFAULT_KAFKA_LOG_AGGREGATION_WINDOW_MS, maxTrackedKeys: MAX_AGGREGATED_KAFKA_LOG_KEYS },
	) {
		this._inner = inner;
		const parsed = KafkaLogAggregationOptionsSchema.parse(options);
		this._windowMs = parsed.windowMs;
		this._maxTrackedKeys = parsed.maxTrackedKeys;
	}

	/**
	 * An error diagnostic (first occurrence forwarded, repeats counted).
	 *
	 * **How to use:** called by the client observer.
	 * **Where to use:** as a {@link KafkaLogSink}.
	 * **Design:** sink method.
	 */
	public error(message: string, context: KafkaLogContext): void {
		this.record("error", message, context);
	}

	/**
	 * A warning diagnostic (first occurrence forwarded, repeats counted).
	 *
	 * **How to use:** called by the client observer.
	 * **Where to use:** as a {@link KafkaLogSink}.
	 * **Design:** sink method.
	 */
	public warn(message: string, context: KafkaLogContext): void {
		this.record("warn", message, context);
	}

	/**
	 * An info diagnostic (first occurrence forwarded, repeats counted).
	 *
	 * **How to use:** called by the client observer.
	 * **Where to use:** as a {@link KafkaLogSink}.
	 * **Design:** sink method.
	 */
	public info(message: string, context: KafkaLogContext): void {
		this.record("info", message, context);
	}

	/**
	 * A debug diagnostic (first occurrence forwarded, repeats counted).
	 *
	 * **How to use:** called by the client observer.
	 * **Where to use:** as a {@link KafkaLogSink}.
	 * **Design:** sink method.
	 */
	public debug(message: string, context: KafkaLogContext): void {
		this.record("debug", message, context);
	}

	/**
	 * Diagnostics currently inside an open window (for tests and health introspection).
	 *
	 * **How to use:** `sink.trackedKeyCount()`.
	 * **Where to use:** tests, introspection.
	 * **Design:** query.
	 */
	public trackedKeyCount(): number {
		return this._pending.size;
	}

	/**
	 * Emits every pending repeat count now and stops all timers. Idempotent.
	 *
	 * **How to use:** `sink.dispose()` when the client closes.
	 * **Where to use:** shutdown.
	 * **Design:** flush (nothing is dropped).
	 */
	public dispose(): void {
		for (const [key, open] of [...this._pending]) {
			this.closeWindow(key, open);
		}
	}

	/**
	 * Forwards a first occurrence and opens its window, or counts a repeat.
	 *
	 * **Design:** the decorator's core step.
	 */
	private record(level: KafkaLogLevel, message: string, context: KafkaLogContext): void {
		const key = kafkaLogKey(level, message, context);
		const open = this._pending.get(key);
		if (open !== undefined) {
			open.count += 1;
			return;
		}
		this._inner[level](message, context);
		if (this._pending.size >= this._maxTrackedKeys) {
			return;
		}
		const pending: PendingRepeats = {
			level,
			message,
			context,
			count: 0,
			// A window that dispose() already closed has had this timer cleared, so it only ever fires on an open one.
			timer: setTimeout((): void => {
				this.closeWindow(key, pending);
			}, this._windowMs),
		};
		pending.timer.unref();
		this._pending.set(key, pending);
	}

	/**
	 * Closes `open`, the window filed under `key`: both callers hold it (dispose from the map, the timer from its own
	 * record). Emits the summary line when it repeated.
	 *
	 * **Design:** window close step.
	 */
	private closeWindow(key: string, open: PendingRepeats): void {
		clearTimeout(open.timer);
		this._pending.delete(key);
		if (open.count > 0) {
			this._inner[open.level](open.message, { ...open.context, repeats: { count: open.count, windowMs: this._windowMs } });
		}
	}
}
