import { extractApiKey, type ApiKeyHeaders } from "@kit/api-key";
import type { FastifyRequest } from "fastify";

import type { ApiKeyAuthContext } from "../../../../application/ports/api-key-verification.port";
import type { TillPoint } from "../../../../application/ports/till-resolution.port";
import { readFirstHeader } from "@kit/core";
import { MERCHANT_ACTOR_KEY, type MerchantActor } from "./merchant-actor";

export { isJwtShapedToken } from "@kit/api-key";

/** Metadata key for routes that accept API key authentication. */
export const ALLOW_API_KEY_AUTH_KEY = "allowApiKeyAuth";

/** Request property the verified API key context is attached under. */
export const API_KEY_AUTH_CONTEXT_KEY = "apiKeyAuth";

/** Request property the POS guard attaches the resolved till under. */
export const TILL_POINT_KEY = "posTillPoint";

export type ApiKeyAuthRequest = FastifyRequest & {
	readonly [API_KEY_AUTH_CONTEXT_KEY]?: ApiKeyAuthContext;
	readonly [MERCHANT_ACTOR_KEY]?: MerchantActor;
	readonly [TILL_POINT_KEY]?: TillPoint;
};

/** A route read the till before the POS guard resolved it: it is mis-wired. */
export class TillPointMissingError extends Error {
	public constructor() {
		super("POS till context missing — apply MerchantApiKeyGuard before reading it");
		this.name = "TillPointMissingError";
	}
}

export function getApiKeyAuthFromRequest(request: ApiKeyAuthRequest): ApiKeyAuthContext | undefined {
	return request[API_KEY_AUTH_CONTEXT_KEY];
}

export function hasApiKeyAuthOnRequest(request: ApiKeyAuthRequest): boolean {
	return getApiKeyAuthFromRequest(request) !== undefined;
}

export function setApiKeyAuthOnRequest(request: FastifyRequest, authContext: ApiKeyAuthContext): void {
	Object.assign(request, { [API_KEY_AUTH_CONTEXT_KEY]: authContext });
}

export function getMerchantActorFromRequest(request: ApiKeyAuthRequest): MerchantActor | undefined {
	return request[MERCHANT_ACTOR_KEY];
}

export function setMerchantActorOnRequest(request: FastifyRequest, actor: MerchantActor): void {
	Object.assign(request, { [MERCHANT_ACTOR_KEY]: actor });
}

export function setTillPointOnRequest(request: FastifyRequest, point: TillPoint): void {
	Object.assign(request, { [TILL_POINT_KEY]: point });
}

/** The till the POS guard resolved; throws {@link TillPointMissingError} on a route without the guard. */
export function getTillPointFromRequest(request: ApiKeyAuthRequest): TillPoint {
	const point = request[TILL_POINT_KEY];
	if (point === undefined) {
		throw new TillPointMissingError();
	}
	return point;
}

/** The headers a request may present an API key in, as `@kit/api-key` reads them. */
export function apiKeyHeadersOf(request: FastifyRequest): ApiKeyHeaders {
	return { authorization: request.headers.authorization, apiKeyHeader: request.headers["x-api-key"] };
}

/** A raw API key from `Authorization: Bearer` or `X-API-Key` (`@kit/api-key`). */
export function extractApiKeyFromRequest(request: FastifyRequest): string | undefined {
	return extractApiKey(apiKeyHeadersOf(request));
}

/** The first value of a request header, or undefined when absent. */
export function requestHeader(request: FastifyRequest, name: string): string | undefined {
	return readFirstHeader(request.headers[name]);
}
