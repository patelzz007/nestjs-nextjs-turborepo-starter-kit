import {
	actingInTenant as kitActingInTenant,
	actingUserId as kitActingUserId,
	defineActorContext,
	type ActorContext as KitActorContext,
	type ActorContextModel,
	type SystemActorContext as KitSystemActorContext,
	type SystemOrigin,
} from "@kit/core";
import type { z } from "zod";

import { SystemOperationNameSchema, type SystemOperationName } from "./system-operation-names";

// The kit's actor model bound to this product's system-operation catalogue. Every context imports the actor
// vocabulary from here, so an operation outside `SystemOperationNameSchema` neither validates nor typechecks.

export { RequestMetadataSchema, SystemOriginSchema, type RequestMetadata, type SystemOrigin } from "@kit/core";

const ACTOR_MODEL: ActorContextModel<SystemOperationName> = defineActorContext(SystemOperationNameSchema);

export type ActorContext = KitActorContext<SystemOperationName>;
export type SystemActorContext = KitSystemActorContext<SystemOperationName>;

/** Background work: a job, cron, CLI, bootstrap or consumer running one allowlisted operation. */
export const SystemActorSchema: z.ZodType<SystemActorContext> = ACTOR_MODEL.systemActorSchema;

export const ActorContextSchema: z.ZodType<ActorContext> = ACTOR_MODEL.actorContextSchema;

/** The user an actor acts as or on behalf of, or null (an API key, an anonymous caller, background work). */
export function actingUserId(actor: ActorContext): string | null {
	return kitActingUserId(actor);
}

/** The actor bound to the tenant its access was just verified for (only a signed-in user is re-bound). */
export function actingInTenant<TActor extends ActorContext>(actor: TActor, tenantId: string): TActor {
	return kitActingInTenant(actor, tenantId);
}

/** Builds a validated system actor for jobs, cron, CLI, bootstrap, and consumers. */
export function systemActor(operation: SystemOperationName, origin: SystemOrigin, tenantId: string | null, reason: string, actorUserId: string | null): SystemActorContext {
	return ACTOR_MODEL.systemActor(operation, origin, tenantId, reason, actorUserId);
}
