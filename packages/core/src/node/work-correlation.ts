// ============================================
// node/work-correlation.ts - a correlation id for background work (outside an HTTP request)
// ============================================
// Inside a request the request's id is used; outside one (a job, a cron tick, an outbox relay) a fresh id is opened
// for the work and every nested call — and every transaction it runs — reads the same one.
//
// Design: SRP — opening and reading the work's id; DIP — the request's id comes through a port, so no framework is
// needed; implements the kernel's `CorrelationScopePort` (LSP — any caller of the port can use it).

import { AsyncLocalStorage } from "node:async_hooks";

import type { CorrelationScopePort } from "../application/ports/correlation-scope.port";
import { generateCorrelationId } from "./correlation-id";

/** Where the current HTTP request's correlation id comes from (`undefined` outside a request). */
export interface RequestCorrelationSource {
	correlationId(): string | undefined;
}

/** The correlation id of the background work in progress (outside an HTTP request). */
const workCorrelationStorage: AsyncLocalStorage<string> = new AsyncLocalStorage<string>();

/**
 * The id {@link AsyncLocalCorrelationScope} opened for the current background work, or `undefined`.
 *
 * **How to use:** `const id = requestContext.correlationId() ?? currentWorkCorrelationId() ?? generateCorrelationId();`.
 * **Where to use:** code that stamps a correlation id and may run inside or outside a request (a transaction).
 * **Design:** SRP — read only; the scope class is the one writer.
 */
export function currentWorkCorrelationId(): string | undefined {
	return workCorrelationStorage.getStore();
}

/**
 * Reuses the request's correlation id (or the enclosing work's), otherwise opens a fresh one for `work`.
 *
 * **How to use:** `await new AsyncLocalCorrelationScope(requestContext).run(async (correlationId) => { … })`; in
 * NestJS, provide it with a factory (`useFactory: (context) => new AsyncLocalCorrelationScope(context)`).
 * **Where to use:** the system-command runner and any background entry point.
 * **Design:** implements `CorrelationScopePort` (DIP for its callers); the request source is injected (DIP).
 */
export class AsyncLocalCorrelationScope implements CorrelationScopePort {
	private readonly _requestCorrelation: RequestCorrelationSource;

	/**
	 * A scope that prefers `requestCorrelation`'s id.
	 *
	 * **How to use:** `new AsyncLocalCorrelationScope(requestContextService)`.
	 * **Where to use:** once per service (it holds no per-call state).
	 * **Design:** DIP — the request source is a port.
	 */
	public constructor(requestCorrelation: RequestCorrelationSource) {
		this._requestCorrelation = requestCorrelation;
	}

	/**
	 * Runs `work` with the request's id, the enclosing work's id, or a fresh one (opened for `work` and its callees).
	 *
	 * **How to use:** `scope.run(async (correlationId) => doWork(correlationId))`.
	 * **Where to use:** around a unit of background work.
	 * **Design:** SRP — choose or open the id, then delegate; nested calls reuse rather than open (no id churn).
	 */
	public run<TResult>(work: (correlationId: string) => Promise<TResult>): Promise<TResult> {
		const existing: string | undefined = this._requestCorrelation.correlationId() ?? currentWorkCorrelationId();
		if (existing !== undefined) {
			return work(existing);
		}
		const correlationId: string = generateCorrelationId();
		return workCorrelationStorage.run(correlationId, () => work(correlationId));
	}
}
