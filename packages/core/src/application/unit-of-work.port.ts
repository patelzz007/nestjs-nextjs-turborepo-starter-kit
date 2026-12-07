import type { ActorContext } from "./actor-context";

/**
 * One transaction per use case. `TScope` is what the work receives (the product's transaction-bound repositories),
 * `TOperation` its system-operation catalogue.
 */
export interface UnitOfWork<TScope, TOperation extends string = string> {
	/** Runs `work` in one transaction under the actor's RLS context (tenant or system). */
	run<TResult>(actor: ActorContext<TOperation>, work: (scope: TScope) => Promise<TResult>): Promise<TResult>;

	/** Same, but as an allowlisted system operation (`withSystemOperation`). */
	runSystemOperation<TResult>(operation: TOperation, actor: ActorContext<TOperation>, work: (scope: TScope) => Promise<TResult>): Promise<TResult>;
}
