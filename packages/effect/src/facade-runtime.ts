import { Cause, Exit, ManagedRuntime, Option, type Effect, type Layer } from "effect";

/**
 * A program died instead of failing: a bug or a broken invariant inside a kit, not a vendor answer. It carries
 * Effect's rendering of the cause, so the log says where it happened.
 *
 * **How to use:** catch it by `instanceof FacadeDefect` only to log it; never recover from it.
 * **Where to use:** thrown only by {@link FacadeRuntime.run}; a product treats it as an internal error (500).
 * **Design:** Inheritance — a plain `Error` subclass, deliberately not a `DomainError`: a defect is never a business
 * outcome, so a product's domain-error mapping must not answer it.
 */
export class FacadeDefect extends Error {
	/**
	 * Builds the defect from Effect's rendering of the cause.
	 *
	 * **How to use:** `new FacadeDefect(Cause.pretty(cause))`.
	 * **Where to use:** {@link FacadeRuntime.run} only (and tests that build an expected value).
	 * **Design:** SRP — carries the rendering; it decides nothing.
	 */
	public constructor(rendered: string) {
		super(`An Effect program died: ${rendered}`);
		this.name = "FacadeDefect";
	}
}

/**
 * The bridge from an Effect kit to the Promise world (decision E1). It builds the kit's services once (one HTTP
 * connection pool, not one per call), runs programs against them, and turns a typed failure into the `Error` the
 * façade promises (usually a `DomainError`) through the mapping the kit supplies. A defect becomes a
 * {@link FacadeDefect}.
 *
 * **How to use:** a kit's façade class holds one: `new FacadeRuntime(KitLive)`, then `run(program, toFailure)` in each
 * method, and `dispose()` on shutdown (a Nest provider calls it from `onModuleDestroy`).
 * **Where to use:** façade classes only. Effect code composes programs; it never runs them.
 * **Design:** Encapsulation — the managed runtime is private, so nothing else can run programs on it; DIP — depends
 * on the `Layer` it is given, never on a concrete client; SRP — running and translating outcomes, nothing else.
 *
 * @example
 * export class HitPay {
 *   private readonly _runtime = new FacadeRuntime(HitPayLive(options));
 *   public refund(input: RefundInput): Promise<Refund> { return this._runtime.run(refundProgram(input), toPaymentGatewayFailure); }
 *   public dispose(): Promise<void> { return this._runtime.dispose(); }
 * }
 */
export class FacadeRuntime<TServices> {
	private readonly _runtime: ManagedRuntime.ManagedRuntime<TServices, never>;

	/**
	 * Builds the runtime over the kit's layer. The layer is built lazily, on the first `run`, and only once.
	 *
	 * **How to use:** `new FacadeRuntime(KitLive)` in a façade's field initialiser or constructor.
	 * **Where to use:** one per façade instance (one per Nest provider), so one connection pool per vendor.
	 * **Design:** DIP — the layer is injected; tests pass a scripted one.
	 */
	public constructor(layer: Layer.Layer<TServices>) {
		this._runtime = ManagedRuntime.make(layer);
	}

	/**
	 * Runs one program: resolves with its value, rejects with `toFailure(error)` for a typed failure, or with a
	 * {@link FacadeDefect} when the program died or was interrupted.
	 *
	 * **How to use:** `return this._runtime.run(program, toVendorCallFailure);` from a façade method.
	 * **Where to use:** façade methods only, the single place a kit's program meets the Promise world.
	 * **Design:** SRP — the outcome translation lives here once for every façade (DRY).
	 */
	public async run<TValue, TError>(program: Effect.Effect<TValue, TError, TServices>, toFailure: (error: TError) => Error): Promise<TValue> {
		const exit = await this._runtime.runPromiseExit(program);
		if (Exit.isSuccess(exit)) {
			return exit.value;
		}
		const failure = Cause.findErrorOption(exit.cause);
		if (Option.isSome(failure)) {
			throw toFailure(failure.value);
		}
		throw new FacadeDefect(Cause.pretty(exit.cause));
	}

	/**
	 * Releases the services (closes the HTTP connection pool). Calls after it fail.
	 *
	 * **How to use:** `await façade.dispose()` (the façade forwards to this).
	 * **Where to use:** application shutdown (`onModuleDestroy`), and the end of a test that built a runtime.
	 * **Design:** Encapsulation — the only way to reach the managed runtime's lifecycle.
	 */
	public dispose(): Promise<void> {
		return this._runtime.dispose();
	}
}
