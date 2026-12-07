import "reflect-metadata";

import { AsyncLocalStorage } from "node:async_hooks";

import { CaughtValueSchema, type CaughtValue } from "@kit/core/contracts";

// ── Tracked flows (sign-in, password change, …) ──────────────────────────────────────────────────
// A decorated method records one outcome per call — succeeded or failed, how long it took, the user it acted on and
// the failure's stable code — through a recorder its host carries. The method names its user as soon as it knows it,
// so a failure after that (a wrong password, a lockout) still names the user.

/** Any runtime value a decorated method can receive or return. */
export type TrackedFlowValue = object | string | number | boolean | bigint | symbol | null | undefined;

/** One recorded outcome of a tracked flow. */
export interface FlowOutcome<TFlow extends string, TErrorCode extends string> {
	readonly flow: TFlow;
	/** The user the flow acted on, or null when it never resolved one (forgot-password for an unknown email). */
	readonly userId: string | null;
	/** The client type the flow ran for, or null when it is not client-specific. */
	readonly clientType: string | null;
	readonly status: "succeeded" | "failed";
	/** The failure's stable code (never its message), or null on success. */
	readonly error: TErrorCode | null;
	readonly durationMs: number;
}

/**
 * Where outcomes go (a durable outbox event, a metric).
 *
 * **Design:** Port (DIP); `recordFlow` must never throw, so a telemetry failure never replaces the flow's own outcome.
 */
export interface FlowRecorder<TFlow extends string, TErrorCode extends string> {
	recordFlow(outcome: FlowOutcome<TFlow, TErrorCode>): Promise<void>;
}

/** How the tracking reads its host and names failures. */
export interface FlowTrackingOptions<TFlow extends string, TErrorCode extends string> {
	/** The recorder the decorated method's host carries, or undefined when it has none (a wiring bug, refused). */
	recorderOf(host: object): FlowRecorder<TFlow, TErrorCode> | undefined;
	/** The stable code of a failure (the same one the API sends the client). */
	errorCodeOf(caught: CaughtValue): TErrorCode;
	/** How the decorator is named in contract errors (`TrackAuthFlow`); defaults to `@track`. */
	readonly label?: string;
}

/** One tracked method's options. */
export interface TrackFlowOptions<TFlow extends string> {
	readonly flow: TFlow;
	/** Reads the client type from the method's arguments; left out, the flow is not client-specific. */
	readonly clientType?: (...args: readonly TrackedFlowValue[]) => string | null | undefined;
}

/** A tracked async method. */
type TrackedMethod<TArgs extends TrackedFlowValue[], TResult extends TrackedFlowValue> = (this: object, ...args: TArgs) => Promise<TResult>;

/** The method decorator {@link FlowTracking.track} returns. */
export type TrackFlowDecorator = <TArgs extends TrackedFlowValue[], TResult extends TrackedFlowValue>(
	target: object,
	propertyKey: string | symbol,
	descriptor: TypedPropertyDescriptor<TrackedMethod<TArgs, TResult>>,
) => TypedPropertyDescriptor<TrackedMethod<TArgs, TResult>>;

/**
 * Thrown when the tracking contract is violated — always a programming error.
 *
 * **How to use:** let it fail the call; it names the method and what is missing.
 * **Where to use:** thrown by {@link FlowTracking} only.
 * **Design:** Inheritance — an `Error` subclass with its own name (SRP).
 */
export class FlowTrackingError extends Error {
	/**
	 * Names the broken contract.
	 *
	 * **How to use:** thrown by the tracking.
	 * **Where to use:** {@link FlowTracking} only.
	 * **Design:** Error constructor (SRP).
	 */
	public constructor(message: string) {
		super(message);
		this.name = "FlowTrackingError";
	}
}

/**
 * The per-call subject of one tracked flow.
 *
 * **Design:** Encapsulation — the identified user, set once known.
 */
class FlowSubject {
	public userId: string | null = null;
}

/**
 * Tracked flows for one product: `track({ flow })` decorates an async method; `identifySubject(userId)` names the user
 * it acts on from inside it.
 *
 * **How to use:** `const AUTH_FLOWS = new FlowTracking({ recorderOf, errorCodeOf })`, then
 * `@AUTH_FLOWS.track({ flow: "sign-in" })` on a service method that calls `AUTH_FLOWS.identifySubject(user.id)`.
 * **Where to use:** security flows whose outcome must be audited even when they fail.
 * **Design:** Decorator pattern — the wrapper adds recording around the method without changing it (OCP); the recorder
 * and the error naming are injected (DIP); the subject is async-local, so concurrent calls never mix (Encapsulation).
 */
export class FlowTracking<TFlow extends string, TErrorCode extends string> {
	private readonly _subjects: AsyncLocalStorage<FlowSubject> = new AsyncLocalStorage<FlowSubject>();

	/**
	 * Binds the tracking to the product's recorder lookup and error naming.
	 *
	 * **How to use:** `new FlowTracking({ recorderOf, errorCodeOf })` once per product.
	 * **Where to use:** the product's auth module.
	 * **Design:** Constructor injection (DIP).
	 */
	public constructor(private readonly _options: FlowTrackingOptions<TFlow, TErrorCode>) {}

	/**
	 * Names the user the current tracked method acts on. Called outside a tracked method it throws, so a mis-wired call
	 * can never silently record nothing.
	 *
	 * **How to use:** `AUTH_FLOWS.identifySubject(user.id)` as soon as the method has resolved the user.
	 * **Where to use:** inside a method decorated with {@link track}.
	 * **Design:** Query on the async-local subject (Encapsulation).
	 */
	public identifySubject(userId: string): void {
		const subject = this._subjects.getStore();
		if (subject === undefined) {
			throw new FlowTrackingError(`identifySubject() must be called inside a ${this._label} method`);
		}
		subject.userId = userId;
	}

	/**
	 * The decorator recording one outcome per call of an async method, on success and on failure (then rethrowing).
	 * Metadata other decorators stored on the method (route and OpenAPI metadata) is carried over to the wrapper.
	 *
	 * **How to use:** `@AUTH_FLOWS.track({ flow: "change-password", clientType: (input) => … })`.
	 * **Where to use:** async service or controller methods.
	 * **Design:** Decorator pattern (OCP).
	 */
	public track(options: TrackFlowOptions<TFlow>): TrackFlowDecorator {
		return <TArgs extends TrackedFlowValue[], TResult extends TrackedFlowValue>(
			_target: object,
			propertyKey: string | symbol,
			descriptor: TypedPropertyDescriptor<TrackedMethod<TArgs, TResult>>,
		): TypedPropertyDescriptor<TrackedMethod<TArgs, TResult>> => {
			const original = descriptor.value;
			if (original === undefined) {
				throw new FlowTrackingError(`${this._label} can only decorate async methods (${String(propertyKey)})`);
			}
			// An arrow keeps `this` as the tracking; the wrapper below is a `function` so its `this` is the method's host.
			const run = (host: object, args: TArgs): Promise<TResult> =>
				this.runTracked(host, options, String(propertyKey), args, (): Promise<TResult> => original.apply(host, args));
			const tracked = function (this: object, ...args: TArgs): Promise<TResult> {
				return run(this, args);
			};
			for (const key of Reflect.getOwnMetadataKeys(original)) {
				Reflect.defineMetadata(key, Reflect.getOwnMetadata(key, original), tracked);
			}
			Object.defineProperty(tracked, "name", { value: original.name });
			descriptor.value = tracked;
			return descriptor;
		};
	}

	/**
	 * The decorator's name in contract errors.
	 *
	 * **Design:** Accessor with the default in one place (SRP).
	 */
	private get _label(): string {
		return this._options.label ?? "@track";
	}

	/**
	 * Runs one call inside its own subject scope and records its outcome.
	 *
	 * **Design:** SRP — timing, recording and rethrowing for one call.
	 */
	private async runTracked<TResult>(
		host: object,
		options: TrackFlowOptions<TFlow>,
		method: string,
		args: readonly TrackedFlowValue[],
		call: () => Promise<TResult>,
	): Promise<TResult> {
		const recorder = this._options.recorderOf(host);
		if (recorder === undefined) {
			throw new FlowTrackingError(`${this._label}("${options.flow}") on ${method}: the host has no flow recorder`);
		}
		const startedAt = performance.now();
		const subject = new FlowSubject();
		const record = async (status: FlowOutcome<TFlow, TErrorCode>["status"], error: TErrorCode | null): Promise<void> => {
			await recorder.recordFlow({
				flow: options.flow,
				userId: subject.userId,
				clientType: options.clientType?.(...args) ?? null,
				status,
				error,
				durationMs: Math.round(performance.now() - startedAt),
			});
		};
		try {
			const result = await this._subjects.run(subject, call);
			await record("succeeded", null);
			return result;
		} catch (caught) {
			// A value no schema recognises arrives as `undefined`, which the product names as an internal error.
			await record("failed", this._options.errorCodeOf(CaughtValueSchema.safeParse(caught).data));
			throw caught;
		}
	}
}
