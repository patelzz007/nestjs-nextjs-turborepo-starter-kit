// ============================================
// react/hooks.ts - React hooks over the tRPC-style caller
// ============================================
// The `./react` entry: binds every router leaf to TanStack Query
// (`useQuery` / `usePrefetch` / `useMutation`). Imports only `react` and
// `@tanstack/react-query` besides the core — no DOM, no Next — so the web apps
// and the mobile app share it. Query keys come from the router defs
// (`def.queryKey(input)`), the one key factory every client uses.

import {
	useQuery as rqUseQuery,
	useMutation as rqUseMutation,
	useQueryClient,
	type UseQueryOptions,
	type UseQueryResult,
	type UseMutationOptions,
	type UseMutationResult,
} from "@tanstack/react-query";
import { IDEMPOTENCY_KEY_HEADER, type DataValue, type SerializableInput } from "@workspace/shared";
import { useCallback } from "react";

import { createMutationCaller, createQueryCaller, type ApiRequestContext, type ApiResponse, type ProcedureCallOptions } from "../request";
import { assertCompleteRouterTree, mapRouterTree, type MutationDef, type ProcedureDef, type QueryDef, type RouterTreeValue } from "../router";

/** A GET procedure on the client — `.useQuery()` / `.usePrefetch()` / `.fetch()` / `.fetchOrThrow()`. */
export interface ClientQueryProcedure<Input, Resp> {
	useQuery(input: Input, queryOptions?: Omit<UseQueryOptions<Resp, Error, Resp>, "queryKey" | "queryFn">): UseQueryResult<Resp>;
	/**
	 * A stable callback that warms the cache for `input` — call it on hover or focus, before the
	 * person commits, so the matching `useQuery` renders at once instead of loading. Same query key
	 * and fetcher as `useQuery`; an entry fresher than `staleTime` is not fetched again.
	 */
	usePrefetch(prefetchOptions?: { readonly staleTime?: number }): (input: Input) => void;
	fetch(input: Input, options?: ProcedureCallOptions): Promise<ApiResponse<Resp>>;
	fetchOrThrow(input: Input, options?: ProcedureCallOptions): Promise<Resp>;
}

/**
 * One call of an idempotent mutation: the input, and the key that makes a
 * retry safe. The caller keeps one key per thing the person is sending (a
 * draft) and sends it again on a retry, so the API answers the first result
 * instead of acting twice; a new draft gets a new key.
 */
export interface IdempotentMutationCall<Input> {
	readonly input: Input;
	readonly idempotencyKey: string;
}

/** A mutation procedure on the client — `.useMutation()` / `.useIdempotentMutation()` / `.mutate()`. */
export interface ClientMutationProcedure<Input, Resp> {
	useMutation(mutationOptions?: UseMutationOptions<Resp, Error, Input>): UseMutationResult<Resp, Error, Input>;
	/** Sends each call's key as the `Idempotency-Key` header, for endpoints marked `@Idempotent()`. */
	useIdempotentMutation(mutationOptions?: UseMutationOptions<Resp, Error, IdempotentMutationCall<Input>>): UseMutationResult<Resp, Error, IdempotentMutationCall<Input>>;
	mutate(input: Input, options?: ProcedureCallOptions): Promise<Resp>;
}

/** Recursively maps the router tree to client procedures with React hooks. */
export type ClientRouterTree<R extends object> = {
	[K in keyof R]: ClientRouterTreeBranch<R[K]>;
};

/**
 * A GET procedure bound to TanStack Query: `useQuery` and `usePrefetch` share one key (`def.queryKey(input)`) and
 * one fetcher, plus the plain `fetch` / `fetchOrThrow`.
 *
 * **How to use:** built for you by {@link buildClientRouter}; call `api.users.list.useQuery(input)`.
 * **Where to use:** this module (the router builder); tests of one procedure.
 * **Design:** Adapter — the framework-free caller behind React hooks; a prefetch failure is swallowed (best effort),
 * so `useQuery` reports it.
 */
export function createQueryProcedure<Input extends SerializableInput, Resp extends DataValue>(
	context: ApiRequestContext,
	def: QueryDef<Input, Resp>,
): ClientQueryProcedure<Input, Resp> {
	const caller = createQueryCaller(context, def);
	return {
		useQuery: (input, queryOptions?): UseQueryResult<Resp> => {
			return rqUseQuery<Resp, Error, Resp>({
				queryKey: def.queryKey(input),
				queryFn: ({ signal }): Promise<Resp> => caller.fetchOrThrow(input, { signal }),
				...queryOptions,
			});
		},
		usePrefetch: (prefetchOptions?): ((input: Input) => void) => {
			const queryClient = useQueryClient();
			const staleTime = prefetchOptions?.staleTime;
			return useCallback(
				(input: Input): void => {
					queryClient
						.query({
							queryKey: def.queryKey(input),
							queryFn: ({ signal }): Promise<Resp> => caller.fetchOrThrow(input, { signal }),
							...(staleTime === undefined ? {} : { staleTime }),
						})
						.catch((): void => {
							// A prefetch is a best-effort warm-up: a failure leaves `useQuery` to fetch, and report, on its own.
						});
				},
				[queryClient, staleTime],
			);
		},
		fetch: (input: Input, options?: ProcedureCallOptions): Promise<ApiResponse<Resp>> => caller.fetch(input, options),
		fetchOrThrow: (input: Input, options?: ProcedureCallOptions): Promise<Resp> => caller.fetchOrThrow(input, options),
	};
}

/**
 * A mutation procedure bound to TanStack Query: `useMutation`, `useIdempotentMutation` (sends the call's key as
 * `Idempotency-Key`) and the plain `mutate`.
 *
 * **How to use:** built by {@link buildClientRouter}; call `api.rewards.create.useIdempotentMutation()`.
 * **Where to use:** this module; tests.
 * **Design:** Adapter over the mutation caller; idempotency is opt-in per endpoint, carried as data by the caller.
 */
export function createMutationProcedure<Input extends SerializableInput, Resp extends DataValue>(
	context: ApiRequestContext,
	def: MutationDef<Input, Resp>,
): ClientMutationProcedure<Input, Resp> {
	const caller = createMutationCaller(context, def);
	return {
		useMutation: (mutationOptions?): UseMutationResult<Resp, Error, Input> =>
			rqUseMutation<Resp, Error, Input>({
				mutationFn: (input: Input): Promise<Resp> => caller.mutate(input),
				...mutationOptions,
			}),
		useIdempotentMutation: (mutationOptions?): UseMutationResult<Resp, Error, IdempotentMutationCall<Input>> =>
			rqUseMutation<Resp, Error, IdempotentMutationCall<Input>>({
				mutationFn: ({ input, idempotencyKey }: IdempotentMutationCall<Input>): Promise<Resp> =>
					caller.mutate(input, { headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey } }),
				...mutationOptions,
			}),
		mutate: (input: Input, options?: ProcedureCallOptions): Promise<Resp> => caller.mutate(input, options),
	};
}

/**
 * The query or mutation binding of `def`, by its kind.
 *
 * **How to use:** `createProcedureForDef(context, def)`.
 * **Where to use:** {@link buildClientRouter}'s leaf mapper.
 * **Design:** a Factory that dispatches on the def's discriminator (one place decides).
 */
export function createProcedureForDef<Input extends SerializableInput, Resp extends DataValue>(
	context: ApiRequestContext,
	def: ProcedureDef<Input, Resp>,
): ClientQueryProcedure<Input, Resp> | ClientMutationProcedure<Input, Resp> {
	if (def.kind === "query") {
		return createQueryProcedure(context, def);
	}
	return createMutationProcedure(context, def);
}

/**
 * Maps one router value to its client binding. Router values are always procedure
 * defs or nested routers (objects); a non-object value (never produced by
 * `defineQuery` / `defineMutation`) passes through unchanged.
 */
type ClientRouterTreeBranch<V> =
	V extends QueryDef<infer Input, infer Resp>
		? ClientQueryProcedure<Input, Resp>
		: V extends MutationDef<infer Input, infer Resp>
			? ClientMutationProcedure<Input, Resp>
			: V extends object
				? ClientRouterTree<V>
				: V;

/**
 * Walks an endpoint router tree and binds every leaf to a React procedure.
 * Transport is delegated to the tRPC-style caller in `request.ts`.
 *
 * **How to use:** `const api = buildClientRouter(apiRouter, createApiClientContext(config))`.
 * **Where to use:** each app's API provider, once.
 * **Design:** Composite walk over the router tree (`mapRouterTree`), checked complete afterwards, so a typed client
 * can never miss a leaf.
 */
export function buildClientRouter<R extends object>(router: R, context: ApiRequestContext): ClientRouterTree<R> {
	const { nodes, settledKeys } = mapRouterTree<R, ClientRouterTreeBranch<RouterTreeValue>>(router, {
		leaf: (def): ClientRouterTreeBranch<RouterTreeValue> => createProcedureForDef(context, def),
		router: (subtree): ClientRouterTreeBranch<RouterTreeValue> => buildClientRouter(subtree, context),
	});
	assertCompleteRouterTree<R, ClientRouterTree<R>>(router, nodes, settledKeys);
	return nodes;
}
