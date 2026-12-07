// ============================================
// memory/heap-growth-detector.ts - is the post-GC heap growing (a leak), or just garbage / warm-up / a full cache?
// ============================================
// Design: SRP — the trend decision only (no timers, no logging); Encapsulation — the bucket list is private and
// bounded; pure given its samples, so it is tested with synthetic heaps.

/** Bytes in one MiB — thresholds are configured in MB, heap sizes are measured in bytes. */
export const BYTES_PER_MB = 1024 * 1024;

/**
 * The window is split into this many buckets; each keeps only the LOWEST post-GC heap seen in it. Memory stays
 * bounded however often the GC runs, and a short-lived spike (a large request in flight during a GC) never becomes
 * the floor.
 */
export const HEAP_FLOOR_BUCKETS_PER_WINDOW = 60;

/** Below this many buckets with a sample, the window says nothing reliable about a trend. */
export const MIN_HEAP_FLOOR_BUCKETS = 6;

/** The samples must span at least this share of the window before a trend is judged. */
export const MIN_WINDOW_COVERAGE_RATIO = 0.8;

/** Half of a window: the earlier half's floor is compared with the later half's. */
const HALVES = 2;

/** Thresholds of the post-GC heap trend check. */
export interface HeapGrowthDetectionOptions {
	/** Heap samples taken before `startedAt + warmupMs` are ignored. */
	readonly warmupMs: number;
	/** Sliding window the trend is judged over; also the minimum gap between two warnings. */
	readonly windowMs: number;
	/** Rise of the post-GC heap floor from the earlier to the later half of the window that triggers the warning. */
	readonly growthThresholdMb: number;
}

/** Heap in use right after a major (mark-compact) GC — the live set, without collectable garbage. */
export interface HeapSample {
	readonly atEpochMs: number;
	readonly heapUsedBytes: number;
}

/** Outcome of {@link HeapGrowthDetector.assess}. */
export type HeapGrowthAssessment =
	| { readonly status: "warming_up"; readonly judgedFromEpochMs: number }
	| { readonly status: "insufficient_data"; readonly buckets: number; readonly coveredMs: number }
	| {
			readonly status: "stable" | "suspected_leak";
			readonly earlyFloorBytes: number;
			readonly lateFloorBytes: number;
			readonly growthBytes: number;
			readonly coveredMs: number;
	  };

/** One bucket of the window: its index, its start and the lowest post-GC heap seen in it. */
interface HeapFloorBucket {
	readonly index: number;
	readonly startEpochMs: number;
	floorBytes: number;
}

/**
 * Decides whether the post-GC heap keeps growing — the signature of a leak — as opposed to garbage waiting for the
 * next GC, warm-up, or a bounded cache filling up once.
 *
 * Rules:
 * - samples before `startedAt + warmupMs` are ignored;
 * - only the last `windowMs` is judged, and only once it is covered;
 * - the floor (minimum) of the later half of the window is compared with the floor of the earlier half: a leak
 *   raises even the lowest post-GC heap, a bounded cache stops rising once full, and garbage never shows up in a
 *   post-GC sample at all.
 *
 * **How to use:** `const detector = new HeapGrowthDetector(options, startedAt); detector.record(sample);
 * detector.assess(now)`.
 * **Where to use:** behind a post-GC heap probe ({@link MemoryMonitorService} wires both).
 * **Design:** SRP — decision only; Encapsulation — bounded private state.
 */
export class HeapGrowthDetector {
	private readonly _buckets: HeapFloorBucket[] = [];
	private readonly _options: HeapGrowthDetectionOptions;
	private readonly _bucketMs: number;
	private readonly _growthThresholdBytes: number;
	private readonly _judgedFromEpochMs: number;

	/**
	 * A detector judging from `startedAtEpochMs + options.warmupMs`.
	 *
	 * **How to use:** `new HeapGrowthDetector({ warmupMs, windowMs, growthThresholdMb }, Date.now())`.
	 * **Where to use:** once per monitored process.
	 * **Design:** derived limits computed once (no per-sample work).
	 */
	public constructor(options: HeapGrowthDetectionOptions, startedAtEpochMs: number) {
		this._options = options;
		this._bucketMs = options.windowMs / HEAP_FLOOR_BUCKETS_PER_WINDOW;
		this._growthThresholdBytes = options.growthThresholdMb * BYTES_PER_MB;
		this._judgedFromEpochMs = startedAtEpochMs + options.warmupMs;
	}

	/**
	 * Records one post-GC sample (ignored during warm-up); keeps each bucket's floor and drops buckets older than the
	 * window.
	 *
	 * **How to use:** `detector.record({ atEpochMs, heapUsedBytes })` after every major GC.
	 * **Where to use:** the probe's sample callback.
	 * **Design:** SRP — bookkeeping only; O(1) amortised.
	 */
	public record(sample: HeapSample): void {
		if (sample.atEpochMs < this._judgedFromEpochMs) {
			return;
		}
		const index = Math.floor(sample.atEpochMs / this._bucketMs);
		const last = this._buckets.at(-1);
		if (last?.index === index) {
			last.floorBytes = Math.min(last.floorBytes, sample.heapUsedBytes);
		} else {
			this._buckets.push({ index, startEpochMs: index * this._bucketMs, floorBytes: sample.heapUsedBytes });
		}
		this.evictBefore(sample.atEpochMs - this._options.windowMs);
	}

	/**
	 * Buckets currently held (bounded by {@link HEAP_FLOOR_BUCKETS_PER_WINDOW} + 1).
	 *
	 * **How to use:** `expect(detector.bucketCount()).toBeLessThanOrEqual(HEAP_FLOOR_BUCKETS_PER_WINDOW + 1)`.
	 * **Where to use:** tests and diagnostics.
	 * **Design:** read-only view of private state (Encapsulation).
	 */
	public bucketCount(): number {
		return this._buckets.length;
	}

	/**
	 * The trend at `nowEpochMs`: warming up, not enough data, stable, or a suspected leak with the evidence.
	 *
	 * **How to use:** `if (detector.assess(now).status === "suspected_leak") warn(…)`.
	 * **Where to use:** after recording, or on a timer.
	 * **Design:** SRP — decides, never logs.
	 */
	public assess(nowEpochMs: number): HeapGrowthAssessment {
		if (nowEpochMs < this._judgedFromEpochMs) {
			return { status: "warming_up", judgedFromEpochMs: this._judgedFromEpochMs };
		}
		this.evictBefore(nowEpochMs - this._options.windowMs);
		const [first] = this._buckets;
		const coveredMs = first === undefined ? 0 : Math.max(...this._buckets.map((bucket: HeapFloorBucket): number => bucket.startEpochMs)) + this._bucketMs - first.startEpochMs;
		if (first === undefined || this._buckets.length < MIN_HEAP_FLOOR_BUCKETS || coveredMs < this._options.windowMs * MIN_WINDOW_COVERAGE_RATIO) {
			return { status: "insufficient_data", buckets: this._buckets.length, coveredMs };
		}
		const midpointEpochMs = first.startEpochMs + coveredMs / HALVES;
		const earlyFloorBytes = floorOf(this._buckets.filter((bucket: HeapFloorBucket): boolean => bucket.startEpochMs < midpointEpochMs));
		const lateFloorBytes = floorOf(this._buckets.filter((bucket: HeapFloorBucket): boolean => bucket.startEpochMs >= midpointEpochMs));
		const growthBytes = lateFloorBytes - earlyFloorBytes;
		return {
			status: growthBytes >= this._growthThresholdBytes ? "suspected_leak" : "stable",
			earlyFloorBytes,
			lateFloorBytes,
			growthBytes,
			coveredMs,
		};
	}

	/**
	 * Drops buckets that start before `cutoffEpochMs`.
	 *
	 * **Design:** SRP — the one eviction rule, shared by record and assess (DRY).
	 */
	private evictBefore(cutoffEpochMs: number): void {
		let head = this._buckets.at(0);
		while (head !== undefined && head.startEpochMs < cutoffEpochMs) {
			this._buckets.shift();
			head = this._buckets.at(0);
		}
	}
}

/**
 * The lowest floor among `buckets`.
 *
 * **Design:** SRP — one reduction, named.
 */
function floorOf(buckets: readonly HeapFloorBucket[]): number {
	return Math.min(...buckets.map((bucket: HeapFloorBucket): number => bucket.floorBytes));
}
