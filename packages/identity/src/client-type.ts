import { z } from "zod";

import { firstHeaderValue, type HeaderSource, type RawHeaderValue } from "./credentials";

/** What the resolver reads from a request: its headers and its parsed query. */
export interface ClientTypeSource extends HeaderSource {
	readonly query: object | undefined;
}

/** How a product names and recognises its client types. */
export interface ClientTypeResolverOptions<TClientType extends string> {
	/** The product's client types (`web`, `admin`, `mobile`, …). */
	readonly schema: z.ZodType<TClientType>;
	/** The header that declares it (`X-Client-Type`). */
	readonly header: string;
	/** The query parameter that declares it when the header can't be sent (`client_type`). */
	readonly queryParam: string;
	/** The type of a request that declares none, or an unknown one. */
	readonly fallback: TClientType;
	/** The client types that authenticate with ambient browser credentials (cookies). */
	readonly browserTypes: readonly TClientType[];
}

/** A query's values, read leniently (a query that is not an object reads as empty). */
const QuerySchema = z.record(z.string(), z.union([z.string(), z.array(z.string())])).catch({});

/**
 * The ONE place a request's client type is decided: the header first, then the query parameter, parsed with the
 * product's schema; absent or unknown values resolve to the fallback (exact, case-sensitive match). A client type
 * selects a token TRANSPORT, never a permission: declaring a native type from a browser only switches that request to
 * bearer / body tokens, which a page cannot obtain from its httpOnly cookies.
 *
 * **How to use:** `const CLIENT_TYPES = new ClientTypeResolver({ schema, header, queryParam, fallback, browserTypes })`,
 * then `CLIENT_TYPES.resolve(request)` and `CLIENT_TYPES.usesBrowserCredentials(type)`.
 * **Where to use:** every guard and interceptor that must agree on a request's client type (auth, refresh, cookies,
 * CSRF, app version).
 * **Design:** Encapsulation — the precedence and the fallback live in one object (SRP); the vocabulary is injected
 * (DIP), so a product with other client types needs no change here (OCP).
 */
export class ClientTypeResolver<TClientType extends string> {
	/**
	 * Binds the resolver to the product's client types.
	 *
	 * **How to use:** `new ClientTypeResolver({ … })` once per product.
	 * **Where to use:** the product's HTTP security module.
	 * **Design:** Constructor injection of the vocabulary (DIP).
	 */
	public constructor(private readonly _options: ClientTypeResolverOptions<TClientType>) {}

	/**
	 * The request's validated client type.
	 *
	 * **How to use:** `resolver.resolve(request)`.
	 * **Where to use:** guards and interceptors.
	 * **Design:** Template of one fixed precedence (header → query → fallback).
	 */
	public resolve(request: ClientTypeSource): TClientType {
		const header = firstHeaderValue(request.headers[this._options.header.toLowerCase()]);
		const queryValue: RawHeaderValue = QuerySchema.parse(request.query)[this._options.queryParam];
		const declared = header ?? firstHeaderValue(queryValue);
		const parsed = this._options.schema.safeParse(declared);
		return parsed.success ? parsed.data : this._options.fallback;
	}

	/**
	 * Whether a client type authenticates with ambient browser credentials (cookies), so CSRF defences apply to it.
	 *
	 * **How to use:** `resolver.usesBrowserCredentials(resolver.resolve(request))`.
	 * **Where to use:** cookie readers and CSRF defences.
	 * **Design:** Query method (SRP).
	 */
	public usesBrowserCredentials(clientType: TClientType): boolean {
		return this._options.browserTypes.includes(clientType);
	}
}
