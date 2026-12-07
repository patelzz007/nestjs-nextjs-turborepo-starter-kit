// Builds the API router from the shared contract (plan F-01): every contract leaf becomes a procedure on its own —
// a GET a query, any other method a mutation — and the router lists only what it does differently (a query's cache
// scope, a header, a machine-only route it leaves out). Adding an endpoint to the contract adds it to the router.
//
// **Design:** a Builder over the contract tree with per-node overrides (Open/Closed: a new endpoint needs no router
// edit; Single Responsibility: the contract owns the route, the overrides own only the client's choices). The result's
// type is computed from the contract's and the overrides' types (`RouterFromContract`), and a runtime check proves the
// built tree matches it, so no cast is needed (`assertRouterFromContract`, the same assertion pattern as
// `assertCompleteRouterTree`).
//
// Defaults: a query's scope is its path with the input's path parameters filled in (`/tenants/:tenantSlug/kyb` →
// `["tenants", slug, "kyb"]`), and its `scopeKey` takes the whole input; a file download (`defineFileContract`) is left
// out, since the client fetches those with `fetchDownload`.

import type { ApiContractDef, ApiFileResponseContract, DataValue, Envelope, RestMethod, SerializableInput } from "@workspace/shared";
import { z, ZodType } from "zod";

import { defineMutation, defineQuery, eachRouterEntry, isErasedProcedureDef, type ApiQueryKey, type MutationDef, type ScopedQueryDef } from "./router-model";
import { paramNameOf, pathSegmentsOf } from "./router-request";

/**
 * Leaves a contract leaf or branch out of the router, saying why (a machine-only route the browser never calls, a
 * branch the router nests elsewhere). Its `kind` tells it apart from a procedure (`query` / `mutation`) in the types.
 *
 * **How to use:** through {@link omitFromRouter}.
 * **Where to use:** the overrides passed to {@link routerFromContract}.
 * **Design:** a marker value object (Null Object for "no procedure here") that carries its reason for reviewers.
 */
export class RouterOmission {
	public readonly kind = "omitted";

	/**
	 * @param reason why the entry is left out (shown to reviewers in the router file).
	 *
	 * **How to use:** prefer {@link omitFromRouter}.
	 * **Where to use:** see the class.
	 * **Design:** immutable reason.
	 */
	public constructor(public readonly reason: string) {}
}

/**
 * Leaves a contract leaf or branch out of the router: `integration: omitFromRouter("machine API, API-key auth")`.
 *
 * **How to use:** as a value in the overrides object.
 * **Where to use:** the product router's overrides.
 * **Design:** a named factory, so every omission states its reason.
 */
export function omitFromRouter(reason: string): RouterOmission {
	return new RouterOmission(reason);
}

/** A contract leaf whose body is a file (an export): fetched with `fetchDownload`, never a router procedure. */
interface FileLeaf {
	readonly method: "GET";
	readonly path: string;
	readonly response: ApiFileResponseContract;
}

/** An override that replaces a derived procedure: a `defineQuery` / `defineMutation` result. */
interface ProcedureLike {
	readonly kind: "query" | "mutation";
	readonly path: string;
}

/** No overrides below this node (`object` has no keys, so every key resolves to its default). */
type NoOverrides = object;

/** What a contract node becomes when no override names it: a query, a mutation, a nested router, or left out. */
type DerivedNode<N> = N extends FileLeaf
	? RouterOmission
	: N extends ApiContractDef<infer I extends SerializableInput, "GET", infer D extends DataValue>
		? ScopedQueryDef<I, Envelope<D>, I>
		: N extends ApiContractDef<infer I extends SerializableInput, Exclude<RestMethod, "GET">, infer D extends DataValue>
			? MutationDef<I, Envelope<D>>
			: RouterFromContract<N, NoOverrides>;

/** What a contract node becomes given its override (if any). */
type ResolvedNode<N, O> = O extends RouterOmission ? RouterOmission : O extends ProcedureLike ? O : O extends object ? RouterFromContract<N, O> : DerivedNode<N>;

/** The override for key `K`, or `undefined` when none names it. */
type OverrideAt<O, K> = K extends keyof O ? O[K] : undefined;

/** The contract's keys the router keeps: every one not left out (by an override or as a file download). */
type KeptKeys<C, O> = Exclude<{ [K in keyof C]-?: ResolvedNode<C[K], OverrideAt<O, K>> extends RouterOmission ? undefined : K }[keyof C], undefined>;

/** The router built from contract `C` with overrides `O`: the contract's kept nodes, plus nodes only the overrides add. */
export type RouterFromContract<C, O> = { readonly [K in KeptKeys<C, O>]: ResolvedNode<C[K], OverrideAt<O, K>> } & { readonly [K in Exclude<keyof O, keyof C>]: O[K] };

const RestMethodSchema = z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]);

/** A contract leaf: a method, a path, a zod input and a response contract (anything else is a branch). */
const ContractLeafSchema = z.looseObject({
	method: RestMethodSchema,
	path: z.string(),
	input: z.instanceof(ZodType),
	response: z.looseObject({ kind: z.string() }),
});

/** A plain object (a branch of the contract or of the overrides); zod rejects arrays and functions. */
const BranchSchema = z.object({});

/**
 * Zod-backed guard: a node is an object (a leaf, a branch or an override), never a primitive, array or function.
 *
 * **Design:** a type guard backed by a schema, not `typeof` (rules/28).
 */
function isNode<T>(value: T): value is T & object {
	return BranchSchema.safeParse(value).success;
}

const INVALID_NODE_MESSAGE = "A contract or override node must be an object (a leaf, a branch or an override).";

type AnyContractDef = ApiContractDef<SerializableInput>;

/**
 * Zod-backed guard: a contract leaf (method, path, input schema, response contract).
 *
 * **Design:** schema-backed type guard (rules/28).
 */
function isContractLeaf(value: object): value is AnyContractDef {
	return ContractLeafSchema.safeParse(value).success;
}

/** A file download's response half (`fileResponse`): such a leaf is left out of the router. */
const FileResponseSchema = z.looseObject({ kind: z.literal("file") });

/**
 * A file download leaf: the client fetches it with `fetchDownload`, so the router leaves it out.
 *
 * **Design:** schema-backed predicate.
 */
function isFileContract(node: object): boolean {
	return isContractLeaf(node) && FileResponseSchema.safeParse(node.response).success;
}

/**
 * Whether a contract entry stays out of the router: an omission names it, or it is a file download nothing overrides.
 *
 * **Design:** the one omission rule, shared by the builder and the assertion (DRY: they cannot disagree).
 */
function isLeftOut(contractNode: object, override: object | undefined): boolean {
	return override instanceof RouterOmission || (override === undefined && isFileContract(contractNode));
}

/**
 * A query's default cache scope: its path's segments, with each `:param` replaced by the scope's value
 * (`/tenants/:tenantSlug/kyb` with `{ tenantSlug: "acme" }` → `["tenants", "acme", "kyb"]`). A missing value reads as
 * `null`, so a key never holds `undefined`.
 *
 * **How to use:** `pathKeyOf("/tenants/:tenantSlug/kyb", { tenantSlug: "acme" })`.
 * **Where to use:** derived query scopes, and an override that wants the default scope plus something else.
 * **Design:** pure; reuses the request layer's path parsing (DRY), so keys and URLs agree on parameters.
 */
export function pathKeyOf(path: string, scope: SerializableInput): ApiQueryKey {
	return pathSegmentsOf(path)
		.filter((segment): boolean => segment.length > 0)
		.map((segment): DataValue => {
			const name = paramNameOf(segment);
			return name === null ? segment : (scope?.[name] ?? null);
		});
}

/**
 * The procedure a JSON contract leaf becomes on its own: a GET a query scoped by its path, any other method a
 * mutation. The leaf is copied with its method narrowed, so each factory gets the method type it asks for.
 *
 * **Design:** the default half of the Builder (overrides replace it), narrowing by value instead of a cast.
 */
function derivedProcedureOf(leaf: AnyContractDef): object {
	const { method } = leaf;
	if (method === "GET") {
		const query: ApiContractDef<SerializableInput, "GET"> = { ...leaf, method };
		return defineQuery(query, { scope: (scope: SerializableInput): ApiQueryKey => pathKeyOf(query.path, scope) });
	}
	return defineMutation({ ...leaf, method });
}

/**
 * The node one kept contract entry becomes given its override: the override's procedure, a derived one, or a
 * sub-router.
 *
 * **Design:** override beats default (OCP: the router file lists only differences); recursion for branches.
 */
function resolvedNodeOf(contractNode: object, override: object | undefined): object {
	if (override !== undefined && isErasedProcedureDef(override)) {
		return override;
	}
	return isContractLeaf(contractNode) ? derivedProcedureOf(contractNode) : buildRouterNodes(contractNode, override ?? {});
}

/**
 * Every entry of a contract or override level, by key; a value that is not an object throws.
 *
 * **Design:** one validated read of a level (DRY between builder and assertion).
 */
function nodesOf(level: object): ReadonlyMap<string, object> {
	const entries = new Map<string, object>();
	eachRouterEntry(level, (key, value) => {
		if (!isNode(value)) {
			throw new Error(INVALID_NODE_MESSAGE);
		}
		entries.set(key, value);
	});
	return entries;
}

/**
 * Builds one level of the router: each contract entry resolved, then the entries only the overrides add.
 *
 * **Design:** the Builder's recursive step.
 */
function buildRouterNodes(contract: object, overrides: object): Record<string, object> {
	const router: Record<string, object> = {};
	const byKey = nodesOf(overrides);
	const entries = nodesOf(contract);
	entries.forEach((value, key): void => {
		const override = byKey.get(key);
		if (!isLeftOut(value, override)) {
			router[key] = resolvedNodeOf(value, override);
		}
	});
	byKey.forEach((value, key): void => {
		if (!entries.has(key) && !(value instanceof RouterOmission)) {
			router[key] = value;
		}
	});
	return router;
}

/**
 * Proves a router matches `RouterFromContract<C, O>`: every contract entry is present unless left out (an omission or
 * a file download), and every entry only the overrides add is present. Throws, naming the first missing entry.
 *
 * `routerFromContract` runs it on what it builds (that is how its result is typed without a cast); use it to check a
 * router assembled any other way against the same contract and overrides.
 *
 * **How to use:** `assertRouterFromContract(router, apiContract, overrides)` (narrows `router`'s type).
 * **Where to use:** {@link routerFromContract}; tests.
 * **Design:** a TypeScript assertion function — a runtime proof replaces a type cast.
 */
export function assertRouterFromContract<C extends object, O extends object>(router: object, contract: C, overrides: O): asserts router is RouterFromContract<C, O> {
	const byKey = nodesOf(overrides);
	const entries = nodesOf(contract);
	entries.forEach((value, key): void => {
		if (!isLeftOut(value, byKey.get(key)) && !Object.hasOwn(router, key)) {
			throw new Error(`The router built from the contract is missing "${key}".`);
		}
	});
	byKey.forEach((value, key): void => {
		if (!entries.has(key) && !(value instanceof RouterOmission) && !Object.hasOwn(router, key)) {
			throw new Error(`The router built from the contract is missing the override "${key}".`);
		}
	});
}

/**
 * The router of `contract`: every leaf derived (queries keyed by their path, mutations as they are, file downloads
 * left out), with `overrides` replacing a leaf (`defineQuery(…, { scope })`), leaving one out (`omitFromRouter`),
 * descending into a branch (a nested object), or adding a node the contract does not have.
 *
 * Use it once per product router (`apiRouter = routerFromContract(apiContract, { … })`); list an override only where
 * the client's choice differs from the default.
 *
 * **How to use:** `export const apiRouter = routerFromContract(apiContract, { auth: { me: defineQuery(…) } })`.
 * **Where to use:** `router.ts`, once per product router.
 * **Design:** Builder with per-node overrides (OCP: a new endpoint needs no router edit); typed without a cast.
 */
export function routerFromContract<C extends object, O extends object>(contract: C, overrides: O): RouterFromContract<C, O> {
	const router = buildRouterNodes(contract, overrides);
	assertRouterFromContract(router, contract, overrides);
	return router;
}
