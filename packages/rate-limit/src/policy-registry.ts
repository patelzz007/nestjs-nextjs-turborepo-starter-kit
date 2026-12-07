// Every named limit, in one list (ADR 071). Each module registers the policies it counts (at init), so an admin
// page can list every limit applied without the platform knowing the modules. The names are the ones the limiter
// keys and the refusal log use: SCREAMING_SNAKE, one per policy.

import type { RateLimitAlgorithm } from "./contracts";
import type { RateLimitFailMode, RateLimitSubjectKind } from "./rate-limiter.port";

export interface RateLimitPolicyDescriptor {
	readonly name: string;
	readonly algorithm: RateLimitAlgorithm;
	readonly subject: RateLimitSubjectKind;
	/** The limit as people read it: "5 per 1 min", "50/s, burst 200". */
	readonly limit: string;
	readonly failMode: RateLimitFailMode;
	/** Whether repeated refusals escalate into a penalty. */
	readonly penalty: boolean;
}

const MS_PER_SECOND = 1_000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

/**
 * "1 min", "1 h", "1 day", "30 s": the largest whole unit of a window.
 *
 * **How to use:** `describeWindow(60_000)` → `"1 min"`.
 * **Where to use:** policy descriptions an operator reads.
 * **Design:** pure function.
 */
export function describeWindow(windowMs: number): string {
	const seconds = windowMs / MS_PER_SECOND;
	const minutes = seconds / SECONDS_PER_MINUTE;
	const hours = minutes / MINUTES_PER_HOUR;
	const days = hours / HOURS_PER_DAY;
	if (Number.isInteger(days)) {
		return `${String(days)} day${days === 1 ? "" : "s"}`;
	}
	if (Number.isInteger(hours)) {
		return `${String(hours)} h`;
	}
	if (Number.isInteger(minutes)) {
		return `${String(minutes)} min`;
	}
	return `${String(Math.round(seconds))} s`;
}

/**
 * "5 per 1 min".
 *
 * **How to use:** `limit: describeSlidingWindow(5, 60_000)` in a policy descriptor.
 * **Where to use:** registering a sliding-window policy.
 * **Design:** pure function.
 */
export function describeSlidingWindow(limit: number, windowMs: number): string {
	return `${String(limit)} per ${describeWindow(windowMs)}`;
}

/**
 * "50/s, burst 200".
 *
 * **How to use:** `limit: describeTokenBucket(50, 200)` in a policy descriptor.
 * **Where to use:** registering a token-bucket policy.
 * **Design:** pure function.
 */
export function describeTokenBucket(ratePerSecond: number, burst: number): string {
	return `${String(ratePerSecond)}/s, burst ${String(burst)}`;
}

/**
 * Thrown when two modules claim the same policy name: names key the limiter and must stay unique.
 *
 * **How to use:** let it fail the boot.
 * **Where to use:** thrown only by {@link RateLimitPolicyRegistry.register}.
 * **Design:** a typed error (Liskov: an `Error` callers can narrow with `instanceof`).
 */
export class DuplicateRateLimitPolicyError extends Error {
	/**
	 * Names the duplicated policy.
	 *
	 * **How to use:** thrown by the registry; never constructed by callers.
	 * **Where to use:** policy registration.
	 * **Design:** typed error constructor.
	 */
	public constructor(name: string) {
		super(`Rate-limit policy "${name}" is registered twice`);
		this.name = "DuplicateRateLimitPolicyError";
	}
}

/**
 * Every rate-limit policy the service enforces, registered by the module that owns it, so one screen can list them.
 *
 * **How to use:** `registry.register({ name, algorithm, subject, limit, failMode, penalty })` from `onModuleInit`.
 * **Where to use:** one instance per service; read by the admin rate-limit screen.
 * **Design:** Registry (plug-in descriptors, Open/Closed), fail-fast on duplicates.
 */
export class RateLimitPolicyRegistry {
	private readonly _policies: Map<string, RateLimitPolicyDescriptor> = new Map<string, RateLimitPolicyDescriptor>();

	/**
	 * Adds descriptors; a name already registered is a wiring error.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** module start-up.
	 * **Design:** plugin registration, fail fast.
	 */
	public register(...descriptors: readonly RateLimitPolicyDescriptor[]): void {
		for (const descriptor of descriptors) {
			if (this._policies.has(descriptor.name)) {
				throw new DuplicateRateLimitPolicyError(descriptor.name);
			}
			this._policies.set(descriptor.name, descriptor);
		}
	}

	/**
	 * Every registered policy, by name.
	 *
	 * **How to use:** `registry.all()`.
	 * **Where to use:** the admin rate-limit screen.
	 * **Design:** read-only snapshot, deterministic order.
	 */
	public all(): readonly RateLimitPolicyDescriptor[] {
		return [...this._policies.values()].sort((left, right): number => left.name.localeCompare(right.name));
	}
}
