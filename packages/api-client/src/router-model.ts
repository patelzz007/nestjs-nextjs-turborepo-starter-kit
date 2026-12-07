// The API router's definition model (plan F-01: split from router.ts): what a procedure is (a query or a mutation),
// how one is declared from its contract leaf, and how a router tree is walked.
//
// **Design:** a procedure is plain data — the contract leaf's method, path and schemas plus the client's own concerns
// (a query's cache scope, a mutation's body / query routing). `defineQuery` / `defineMutation` are Factory Functions
// over a contract leaf, so the client never re-declares a route (Single Responsibility: the contract owns the route,
// the router owns the cache). `mapRouterTree` is the one walker every caller kind builds on (Template Method through
// the `RouterTreeMapper` strategy: the browser caller, the React client router and the SSR caller differ only in it).
//
// The input/output type parameters are CONSTRAINED (`SerializableInput` / `DataValue`) so the shared pipeline can be
// typed end to end with generics — no type erasure, no `unknown`, no casts.

import type { ApiAccess, ApiContractDef, DataValue, Envelope, RestMethod, SerializableInput } from "@workspace/shared";
import { z, ZodType } from "zod";

/**
 * One TanStack Query cache key: a scope followed by the parsed input. Assignable to TanStack's `QueryKey`.
 *
 * Keys are plain data, with no TanStack import: the same key works with any TanStack Query adapter and in SSR
 * hydration. Every query key is `[...scope, input]`, so no input field can be left out of a key, and
 * `def.scopeKey(scope)` is a prefix of every key the def produces for that scope.
 */
export type ApiQueryKey = readonly DataValue[];

/** Per-procedure request options: headers every call of the procedure carries. */
export interface ProcedureBaseOptions {
	readonly headers?: Record<string, string> | undefined;
}

/** A GET procedure: input → path params + query string, response → typed payload. */
export interface QueryDef<Input extends SerializableInput, Resp extends DataValue> {
	readonly kind: "query";
	readonly method: "GET";
	/** Path template; `:name` segments are filled from the input. */
	readonly path: string;
	/**
	 * Who may call the route, from the contract (`"public"` = `@Public()` on the API). The SSR caller fetches a public
	 * route even without a session cookie.
	 */
	readonly access: ApiAccess;
	/** Single typed input, validated before every call (tRPC-style). */
	readonly inputSchema: ZodType<Input>;
	readonly responseSchema: ZodType<Resp>;
	/** Derives the react-query key from the (parsed) input — server and client MUST agree. */
	readonly queryKey: (input: Input) => ApiQueryKey;
	/**
	 * The cache scope of an input: a prefix of `queryKey(input)` and of every other key in the same scope —
	 * invalidate / read the cache with it. `ScopedQueryDef` narrows the parameter to just the scope's fields.
	 */
	readonly scopeKey: (scope: Input) => ApiQueryKey;
	readonly baseOptions?: ProcedureBaseOptions | undefined;
}

/** A query def plus its invalidation prefix. */
export interface ScopedQueryDef<Input extends SerializableInput & Scope, Resp extends DataValue, Scope extends SerializableInput> extends QueryDef<Input, Resp> {
	/** Prefix of every key this def produces for `scope` — invalidate / read the cache with it. */
	readonly scopeKey: (scope: Scope) => ApiQueryKey;
}

/**
 * A POST/PUT/PATCH/DELETE procedure: input → path params + JSON body, response → typed payload. Deliberately has no
 * query key: a mutation is not cached, and a key built from its input would copy tokens and personal data into the
 * cache and the DevTools.
 */
export interface MutationDef<Input extends SerializableInput, Resp extends DataValue> {
	readonly kind: "mutation";
	readonly method: Exclude<RestMethod, "GET">;
	readonly path: string;
	readonly inputSchema: ZodType<Input>;
	readonly responseSchema: ZodType<Resp>;
	readonly baseOptions?: ProcedureBaseOptions | undefined;
	/** Maps the input to the request body. Default: every input key not consumed by a `:param` segment or listed in `toQuery`. */
	readonly toBody?: ((input: Input) => DataValue) | undefined;
	/** Input keys routed to the QUERY string instead of the body (e.g. `prune({ force })`). */
	readonly toQuery?: readonly string[] | undefined;
}

export type ProcedureDef<Input extends SerializableInput, Resp extends DataValue> = QueryDef<Input, Resp> | MutationDef<Input, Resp>;

/** Erased procedure defs — used when walking a router tree at runtime without per-leaf generics. */
export type ErasedQueryDef = QueryDef<SerializableInput, DataValue>;

export type ErasedMutationDef = MutationDef<SerializableInput, DataValue>;

export type ErasedProcedureDef = ErasedQueryDef | ErasedMutationDef;

/** Nested router record accepted by `createCaller` / `buildClientRouter`. */
export interface RouterTree {
	readonly [key: string]: RouterTreeValue;
}

export type RouterTreeValue = ErasedProcedureDef | RouterTree;

/** A def's schemas are real zod schemas — checked by class, never by an unchecked `z.custom()`. */
const ZodSchemaInstanceSchema = z.instanceof(ZodType);

const ProcedureLeafShapeSchema = z.discriminatedUnion("kind", [
	z.looseObject({
		kind: z.literal("query"),
		method: z.literal("GET"),
		path: z.string(),
		inputSchema: ZodSchemaInstanceSchema,
		responseSchema: ZodSchemaInstanceSchema,
	}),
	z.looseObject({
		kind: z.literal("mutation"),
		method: z.enum(["POST", "PUT", "PATCH", "DELETE"]),
		path: z.string(),
		inputSchema: ZodSchemaInstanceSchema,
		responseSchema: ZodSchemaInstanceSchema,
	}),
]);

/**
 * Zod-backed guard — narrows to an erased procedure def without type assertions.
 *
 * **How to use:** `if (isErasedProcedureDef(node)) bind(node)`.
 * **Where to use:** router walkers (`mapRouterTree`, `routerFromContract`).
 * **Design:** schema-backed type guard (rules/28).
 */
export function isErasedProcedureDef(value: object): value is ErasedProcedureDef {
	return ProcedureLeafShapeSchema.safeParse(value).success;
}

/**
 * Zod-backed guard — nested router branch (not a procedure leaf).
 *
 * **How to use:** `if (isRouterSubtree(node)) walk(node)`.
 * **Where to use:** router walkers.
 * **Design:** defined as the complement of the leaf guard, so the two can never disagree.
 */
export function isRouterSubtree(value: object): value is RouterTree {
	return !isErasedProcedureDef(value);
}

/** Every router node — a procedure def or a nested router — is a plain object (zod rejects arrays and functions). */
const RouterNodeSchema = z.object({});

/**
 * Zod-backed guard — the value is a router node object (not a primitive, array or function): a leaf or a subtree.
 *
 * **Design:** schema-backed type guard.
 */
function isRouterNode<T>(value: T): value is T & RouterTreeValue {
	return RouterNodeSchema.safeParse(value).success;
}

/**
 * Whether `key` is an own key of `router` (narrows it to `keyof R`).
 *
 * **Design:** a type guard instead of a cast on `for…in` keys.
 */
function isRouterTreeKey<R extends object>(router: R, key: string): key is keyof R & string {
	return Object.hasOwn(router, key);
}

/**
 * Iterate a router's own keys with `key` / `value` pairs fully typed.
 *
 * **How to use:** `eachRouterEntry(router, (key, value) => …)`.
 * **Where to use:** every router walker in this package.
 * **Design:** an Iterator over own keys only (inherited keys never become routes).
 */
export function eachRouterEntry<R extends object>(router: R, visit: <K extends keyof R & string>(key: K, value: R[K]) => void): void {
	for (const key in router) {
		if (isRouterTreeKey(router, key)) {
			visit(key, router[key]);
		}
	}
}

/** The nodes {@link mapRouterTree} bound: some keys of `R`, each mapped to a node. */
type MappedRouterTreeNodes<R extends object, TNode extends object> = { [K in keyof R]?: TNode };

/** What {@link mapRouterTree} returns: the bound nodes, plus every key it settled (bound or skipped on purpose). */
export interface MappedRouterTree<R extends object, TNode extends object> {
	readonly nodes: MappedRouterTreeNodes<R, TNode>;
	readonly settledKeys: ReadonlySet<string>;
}

/** How {@link mapRouterTree} binds each entry of a router tree. */
export interface RouterTreeMapper<TNode extends object> {
	/** A procedure leaf → its binding, or `undefined` to leave the key out (the server caller skips mutations). */
	readonly leaf: (def: ErasedProcedureDef) => TNode | undefined;
	/** A nested router → its binding; the caller recurses, since each tree kind binds subtrees its own way. */
	readonly router: (subtree: RouterTree) => TNode;
}

const INVALID_ROUTER_NODE_MESSAGE = "Invalid router node — expected a procedure leaf or nested router.";

/**
 * Walks a router tree and binds every entry through `mapper` — the one walker behind the browser caller, the React
 * client router and the SSR caller. A value that is neither a procedure leaf nor a nested router throws: a
 * primitive, `null`, a function, and an array (a list is never a router — its index keys would silently become route
 * names). Narrow the result to the caller's tree type with {@link assertCompleteRouterTree}.
 *
 * **How to use:** `const { nodes, settledKeys } = mapRouterTree(router, { leaf, router: recurse })`.
 * **Where to use:** `createCaller`, `buildClientRouter`, the SSR caller.
 * **Design:** Template Method through the `RouterTreeMapper` Strategy — the walk is fixed, the binding varies.
 */
export function mapRouterTree<R extends object, TNode extends object>(router: R, mapper: RouterTreeMapper<TNode>): MappedRouterTree<R, TNode> {
	const nodes: MappedRouterTreeNodes<R, TNode> = {};
	const settledKeys = new Set<string>();

	eachRouterEntry(router, (key, value) => {
		if (!isRouterNode(value)) {
			throw new Error(INVALID_ROUTER_NODE_MESSAGE);
		}
		// A router node is a procedure leaf or, failing that, a nested router (as isRouterSubtree says).
		const node: TNode | undefined = isErasedProcedureDef(value) ? mapper.leaf(value) : mapper.router(value);
		// A leaf the mapper declines (the read-only server caller declines every mutation) leaves its key out: it is
		// settled, so the tree counts as complete, but nothing is bound under it.
		if (node !== undefined) {
			nodes[key] = node;
		}
		settledKeys.add(key);
	});

	return { nodes, settledKeys };
}

/**
 * The one completeness guard of every mapped router tree: throws unless every own key of `router` was settled by
 * {@link mapRouterTree}, and otherwise narrows the bound nodes to the caller's tree type `TTree`.
 *
 * **How to use:** `assertCompleteRouterTree<R, CallerTree<R>>(router, nodes, settledKeys); return nodes;`.
 * **Where to use:** right after every {@link mapRouterTree} call.
 * **Design:** an assertion function — a runtime proof instead of a cast.
 */
export function assertCompleteRouterTree<R extends object, TTree>(
	router: R,
	nodes: MappedRouterTreeNodes<R, object> | TTree,
	settledKeys: ReadonlySet<string>,
): asserts nodes is TTree {
	eachRouterEntry(router, (key) => {
		if (!settledKeys.has(key)) {
			throw new Error("Failed to build router tree — one or more router entries were not bound.");
		}
	});
}

/** A query's own options: its cache scope, and headers every call carries. */
export interface QueryOptions<Scope extends SerializableInput> {
	readonly scope: (scope: Scope) => ApiQueryKey;
	readonly baseOptions?: ProcedureBaseOptions | undefined;
}

/**
 * Declares a GET procedure from its shared contract leaf. The contract owns method + path + input + response
 * envelope; this layer adds the cache scope. `scope` receives the parsed input (which must therefore carry every field
 * the scope needs); its own parameter type is what `scopeKey` accepts.
 *
 * **How to use:** `defineQuery(apiContract.users.list, { scope: () => ["users", "list"] })`.
 * **Where to use:** the router overrides, where a query's cache scope differs from its path.
 * **Design:** Factory Function over a contract leaf (the contract owns the route; this adds the cache).
 */
export function defineQuery<Input extends SerializableInput & Scope, Data extends DataValue, Scope extends SerializableInput>(
	contract: ApiContractDef<Input, "GET", Data>,
	opts: QueryOptions<Scope>,
): ScopedQueryDef<Input, Envelope<Data>, Scope> {
	const scopeKey = (scope: Scope): ApiQueryKey => opts.scope(scope);
	return {
		kind: "query",
		method: "GET",
		path: contract.path,
		access: contract.access ?? "authenticated",
		inputSchema: contract.input,
		responseSchema: contract.response.envelope,
		queryKey: (input: Input): ApiQueryKey => (input === undefined ? scopeKey(input) : [...scopeKey(input), input]),
		scopeKey,
		baseOptions: opts.baseOptions,
	};
}

/** A mutation's own options: headers, and how its input splits into body and query string. */
export interface MutationOptions<Input extends SerializableInput> {
	readonly baseOptions?: ProcedureBaseOptions | undefined;
	readonly toBody?: ((input: Input) => DataValue) | undefined;
	readonly toQuery?: readonly string[] | undefined;
}

/**
 * Declares a POST (or PUT/PATCH/DELETE) procedure from its shared contract leaf (which also owns the response
 * envelope). `toQuery` routes input keys to the query string instead of the body.
 *
 * **How to use:** `defineMutation(apiContract.files.prune, { toQuery: ["force"] })`.
 * **Where to use:** the router overrides and the POS router.
 * **Design:** Factory Function over a contract leaf; mutations carry no query key (nothing private is cached).
 */
export function defineMutation<Input extends SerializableInput, Data extends DataValue, M extends Exclude<RestMethod, "GET">>(
	contract: ApiContractDef<Input, M, Data>,
	opts: MutationOptions<Input> = {},
): MutationDef<Input, Envelope<Data>> {
	return {
		kind: "mutation",
		method: contract.method,
		path: contract.path,
		inputSchema: contract.input,
		responseSchema: contract.response.envelope,
		baseOptions: opts.baseOptions,
		toBody: opts.toBody,
		toQuery: opts.toQuery,
	};
}
