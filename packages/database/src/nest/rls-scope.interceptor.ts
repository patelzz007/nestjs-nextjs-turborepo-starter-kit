import type { AsyncLocalStorage } from "node:async_hooks";

import type { CallHandler, ExecutionContext, NestInterceptor } from "@nestjs/common";
import { Observable } from "rxjs";

/**
 * Decides the row-level security context one request runs under — once, before any handler code: a user scoped to
 * their verified tenant, an API key's machine principal, a named system operation, or an anonymous scope.
 *
 * **How to use:** implement `scopeFor` with the product's actor resolution (and any side effects that belong to that
 * one decision, such as binding the actor to the request context).
 * **Where to use:** the product's binding of {@link RlsScopeInterceptor}.
 * **Design:** Strategy / DIP — the interceptor depends on this port, never on how a product authenticates; ISP — one
 * method.
 */
export interface RequestRlsScope<TContext> {
	scopeFor(context: ExecutionContext): TContext;
}

/**
 * Narrows the RLS `AsyncLocalStorage` scope for the rest of the interceptor chain and the controller: the context
 * {@link RequestRlsScope} decides is the one every query of the request sees (the tenant transaction runner reads it
 * from the same storage). Registered as the outermost `APP_INTERCEPTOR`, so nothing runs outside it.
 *
 * **How to use:** a product subclasses it (`@Injectable()`, its own constructor) and calls
 * `super(rlsModel.storage, scope)`; or constructs it directly in a test.
 * **Where to use:** once per NestJS application that uses `defineRlsContext`, as the first `APP_INTERCEPTOR`.
 * **Design:** Template — the run-inside-the-storage step is fixed here, the decision is the port's (OCP: a product
 * changes who gets which scope without touching this); SRP — scoping only.
 */
export class RlsScopeInterceptor<TContext> implements NestInterceptor {
	/**
	 * Binds the interceptor to the RLS storage and the product's scope decision.
	 *
	 * **How to use:** `super(rls.storage, new ProductRequestScope(…))` from the product's subclass.
	 * **Where to use:** the product's interceptor subclass, or a test.
	 * **Design:** DIP — both collaborators are injected.
	 */
	public constructor(
		private readonly _storage: AsyncLocalStorage<TContext>,
		private readonly _scope: RequestRlsScope<TContext>,
	) {}

	/**
	 * Decides the request's scope, then runs the rest of the chain inside it; the subscription is torn down with the
	 * inner one, so cancelling the request cancels the handler.
	 *
	 * **How to use:** called by Nest for every request.
	 * **Where to use:** Nest's interceptor pipeline only.
	 * **Design:** SRP — one scope per request, decided once.
	 */
	public intercept<TResult>(context: ExecutionContext, next: CallHandler<TResult>): Observable<TResult> {
		const scope = this._scope.scopeFor(context);
		return new Observable<TResult>((subscriber) => this._storage.run(scope, () => next.handle().subscribe(subscriber)));
	}
}
