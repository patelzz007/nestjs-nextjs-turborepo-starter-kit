import "reflect-metadata";

import type { ExecutionContext } from "@nestjs/common";
import { ROUTE_ARGS_METADATA } from "@nestjs/common/constants";
import { z } from "zod";

/** What a custom parameter decorator's factory may answer for a request. */
type ResolvedParameter = object | string | number | boolean | bigint | symbol | null | undefined;

/** The factory `createParamDecorator` stores, called by Nest with the decorator's data and the request's context. */
type StoredParameterFactory = (data: ResolvedParameter, context: ExecutionContext) => ResolvedParameter;

/** One stored route argument: its decorator's data and the factory Nest calls per request. */
const StoredRouteArgumentSchema = z.object({
	data: z.custom<ResolvedParameter>(() => true),
	factory: z.custom<StoredParameterFactory>((value) => value instanceof Function),
});

/** The custom route arguments of one handler, keyed `<type>:<index>` (Nest's `ROUTE_ARGS_METADATA`). */
const StoredRouteArgumentsSchema = z.record(z.string(), StoredRouteArgumentSchema);

/**
 * What a custom parameter decorator (`createParamDecorator`) resolves for `context`, exactly as Nest resolves it per
 * request: the decorator is applied to a throwaway handler, and the factory Nest stored is called with the
 * decorator's data. `schema` reads the answer, so no test casts it.
 */
export function resolveParameter<TSchema extends z.ZodType>(decorator: ParameterDecorator, context: ExecutionContext, schema: TSchema): z.output<TSchema> {
	class Holder {
		public handler(): void {}
	}
	decorator(Holder.prototype, "handler", 0);
	const stored = StoredRouteArgumentsSchema.parse(Reflect.getMetadata(ROUTE_ARGS_METADATA, Holder, "handler") ?? {});
	const [argument] = Object.values(stored);
	if (argument === undefined) {
		throw new Error("The decorator stored no custom route argument: it is not a createParamDecorator decorator");
	}
	return schema.parse(argument.factory(argument.data, context));
}
