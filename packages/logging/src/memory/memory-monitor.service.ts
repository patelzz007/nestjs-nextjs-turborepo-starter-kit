// ============================================
// memory/memory-monitor.service.ts - leak detection on the post-GC heap, as one structured warning per window
// ============================================
// Raw `heapUsed` between collections rises steadily on an idle process — that is garbage waiting for the next major
// GC, not a leak — so it is never compared against a start-up baseline. `HeapGrowthDetector` judges the post-GC floor
// over a sliding window after a warm-up; this service feeds it and logs ONE warning per window while a leak is
// suspected.
//
// Design: Mediator between the probe (a port) and the detector; DIP — options and probe are injected by token;
// SRP — lifecycle and reporting, no decision logic.

import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";

import { BYTES_PER_MB, HeapGrowthDetector, type HeapGrowthAssessment, type HeapGrowthDetectionOptions, type HeapSample } from "./heap-growth-detector";
import { POST_GC_HEAP_PROBE, type PostGcHeapProbe } from "./post-gc-heap-probe";

/** What the monitor is told: whether it runs, and the leak thresholds. */
export interface MemoryMonitorOptions {
	readonly enabled: boolean;
	readonly leakDetection: HeapGrowthDetectionOptions;
}

/** DI token of the {@link MemoryMonitorOptions}. */
export const MEMORY_MONITOR_OPTIONS = Symbol("MEMORY_MONITOR_OPTIONS");

/** Log fields round MB to this many decimals' worth (10 → one decimal). */
const MB_ROUNDING = 10;

/**
 * Bytes as MB with one decimal, for log fields.
 *
 * **Design:** SRP — one unit conversion, named.
 */
function toMb(bytes: number): number {
	return Math.round((bytes / BYTES_PER_MB) * MB_ROUNDING) / MB_ROUNDING;
}

/**
 * Leak detection on the heap measured right after each major GC.
 *
 * **How to use:** provide it with `{ provide: MEMORY_MONITOR_OPTIONS, useFactory: (config) => ({ enabled, leakDetection }) }`
 * and `{ provide: POST_GC_HEAP_PROBE, useFactory: () => new NodePostGcHeapProbe() }`; Nest starts and stops it.
 * **Where to use:** long-running services (always on in production is a sound default).
 * **Design:** Mediator (probe → detector → log); DIP — every collaborator injected; Encapsulation — the stop handle
 * and the last warning time are private.
 */
@Injectable()
export class MemoryMonitorService implements OnModuleInit, OnModuleDestroy {
	private readonly _logger: Logger = new Logger(MemoryMonitorService.name);
	private readonly _options: MemoryMonitorOptions;
	private readonly _probe: PostGcHeapProbe;
	private _stopProbe: (() => void) | null = null;
	private _lastWarningAtEpochMs: number | null = null;

	/**
	 * A monitor over `probe` with `options`.
	 *
	 * **How to use:** Nest builds it; tests call `new MemoryMonitorService(options, manualProbe)`.
	 * **Where to use:** once per process.
	 * **Design:** DIP — both collaborators are tokens.
	 */
	public constructor(@Inject(MEMORY_MONITOR_OPTIONS) options: MemoryMonitorOptions, @Inject(POST_GC_HEAP_PROBE) probe: PostGcHeapProbe) {
		this._options = options;
		this._probe = probe;
	}

	/**
	 * Whether the probe is running.
	 *
	 * **How to use:** `expect(monitor.isRunning()).toBe(true)`.
	 * **Where to use:** tests and health details.
	 * **Design:** read-only view of private state.
	 */
	public isRunning(): boolean {
		return this._stopProbe !== null;
	}

	/**
	 * Starts the probe when enabled (idempotent) and logs the thresholds once.
	 *
	 * **How to use:** Nest calls it at start-up.
	 * **Where to use:** —
	 * **Design:** Template Method hook of Nest's lifecycle; SRP — wiring only.
	 */
	public onModuleInit(): void {
		if (!this._options.enabled || this._stopProbe !== null) {
			return;
		}
		const thresholds = this._options.leakDetection;
		const detector = new HeapGrowthDetector(thresholds, this._probe.nowEpochMs());
		this._stopProbe = this._probe.start((sample: HeapSample): void => {
			detector.record(sample);
			this.report(detector.assess(sample.atEpochMs), sample.atEpochMs);
		});
		this._logger.log(JSON.stringify({ event: "memory.monitor_started", ...thresholds }));
	}

	/**
	 * Stops the probe.
	 *
	 * **How to use:** Nest calls it at shutdown.
	 * **Where to use:** —
	 * **Design:** releases the one resource it owns.
	 */
	public onModuleDestroy(): void {
		this._stopProbe?.();
		this._stopProbe = null;
	}

	/**
	 * Logs a suspected leak, at most once per window.
	 *
	 * **Design:** SRP — rate-limited reporting, apart from detection.
	 */
	private report(assessment: HeapGrowthAssessment, nowEpochMs: number): void {
		if (assessment.status !== "suspected_leak") {
			return;
		}
		const { windowMs, growthThresholdMb } = this._options.leakDetection;
		if (this._lastWarningAtEpochMs !== null && nowEpochMs - this._lastWarningAtEpochMs < windowMs) {
			return;
		}
		this._lastWarningAtEpochMs = nowEpochMs;
		this._logger.warn(
			JSON.stringify({
				event: "memory.leak_suspected",
				earlyFloorMb: toMb(assessment.earlyFloorBytes),
				lateFloorMb: toMb(assessment.lateFloorBytes),
				growthMb: toMb(assessment.growthBytes),
				thresholdMb: growthThresholdMb,
				windowMs,
				coveredMs: assessment.coveredMs,
			}),
		);
	}
}
