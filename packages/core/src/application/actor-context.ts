import { z } from "zod";

/** Request metadata copied into audit entries; null when not applicable (jobs, CLI). */
export const RequestMetadataSchema = z.object({
	requestId: z.string().min(1),
	ip: z.string().nullable(),
	userAgent: z.string().nullable(),
	deviceLabel: z.string().nullable(),
	endpoint: z.string().nullable(),
});

export type RequestMetadata = z.output<typeof RequestMetadataSchema>;

/** Where a system actor's work was triggered from. */
export const SystemOriginSchema = z.enum(["job", "cron", "cli", "bootstrap", "consumer"]);

export type SystemOrigin = z.output<typeof SystemOriginSchema>;

/** A signed-in user acting through a session. */
export interface UserActorContext {
	kind: "user";
	userId: string;
	sessionId: string;
	tenantId: string | null;
	isSuperAdmin: boolean;
	/**
	 * How this user is scoped in Postgres. Identity never widens the session:
	 * a superadmin is a tenant user until a route names its own operation.
	 */
	accessScope: "tenant";
	impersonatorUserId: string | null;
	request: RequestMetadata;
}

/** A tenant's API key (a till, a terminal, an integration), bound to its own tenant. */
export interface ApiKeyActorContext {
	kind: "api_key";
	apiKeyId: string;
	tenantId: string;
	locationId: string | null;
	terminalId: string | null;
	request: RequestMetadata;
}

/** Background work: a job, cron, CLI, bootstrap or consumer running one allowlisted operation of `TOperation`. */
export interface SystemActorContext<TOperation extends string = string> {
	kind: "system";
	operation: TOperation;
	origin: SystemOrigin;
	tenantId: string | null;
	/** Human on whose behalf the operation runs; null for background work with no user. */
	actorUserId: string | null;
	/** Audit line for the system-operation transaction (`SystemDatabaseContext.reason`). */
	reason: string;
}

/** A caller with no credentials. */
export interface AnonymousActorContext {
	kind: "anonymous";
	/** Server-resolved tenant, or null when the request has no tenant. Never a client-supplied id. */
	tenantId: string | null;
	request: RequestMetadata;
}

/**
 * The subject of a verified refresh token (refresh and logout routes): a user whose access token is not on the
 * request, so no session, role or scope is known. Scoped to that user without requiring a tenant.
 */
export interface TokenSubjectActorContext {
	kind: "token_subject";
	userId: string;
	tenantId: string | null;
	request: RequestMetadata;
}

/** Who is acting: every use case, transaction and audit row starts from one. `TOperation` is the product's system-operation catalogue. */
export type ActorContext<TOperation extends string = string> =
	| UserActorContext
	| ApiKeyActorContext
	| SystemActorContext<TOperation>
	| AnonymousActorContext
	| TokenSubjectActorContext;

/** The actor model bound to one product's system-operation catalogue (see {@link defineActorContext}). */
export interface ActorContextModel<TOperation extends string> {
	/** Validates a system actor: its operation must be in the catalogue. */
	readonly systemActorSchema: z.ZodType<SystemActorContext<TOperation>>;
	/** Validates any actor. */
	readonly actorContextSchema: z.ZodType<ActorContext<TOperation>>;
	/** Builds a validated system actor for jobs, cron, CLI, bootstrap, and consumers. */
	systemActor(operation: TOperation, origin: SystemOrigin, tenantId: string | null, reason: string, actorUserId: string | null): SystemActorContext<TOperation>;
}

const IdSchema = z.string().min(1);

/**
 * The actor model for a product whose system operations are `operationSchema` (an allowlist, usually a `z.enum` of
 * byte-stable names that audit rows and the database's RLS functions reference). The product calls it once and
 * exports the bound schemas and builder; a system actor naming an operation outside the catalogue never validates.
 *
 * **How to use:** `export const actors = defineActorContext(SystemOperationSchema); actors.systemActor("outbox.relay", "job", null, "relay", null)`.
 * **Where to use:** once per product, in its application layer.
 * **Design:** Factory binding the actor schemas to the product's catalogue (Dependency Inversion: the kit never knows the operations).
 */
export function defineActorContext<TOperation extends string>(operationSchema: z.ZodType<TOperation>): ActorContextModel<TOperation> {
	const systemActorSchema = z.object({
		kind: z.literal("system"),
		operation: operationSchema,
		origin: SystemOriginSchema,
		tenantId: IdSchema.nullable(),
		actorUserId: IdSchema.nullable(),
		reason: IdSchema,
	});
	const actorContextSchema = z.discriminatedUnion("kind", [
		z.object({
			kind: z.literal("user"),
			userId: IdSchema,
			sessionId: IdSchema,
			tenantId: IdSchema.nullable(),
			isSuperAdmin: z.boolean(),
			accessScope: z.enum(["tenant"]),
			impersonatorUserId: IdSchema.nullable(),
			request: RequestMetadataSchema,
		}),
		z.object({
			kind: z.literal("api_key"),
			apiKeyId: IdSchema,
			tenantId: IdSchema,
			locationId: IdSchema.nullable(),
			terminalId: IdSchema.nullable(),
			request: RequestMetadataSchema,
		}),
		systemActorSchema,
		z.object({
			kind: z.literal("anonymous"),
			tenantId: IdSchema.nullable(),
			request: RequestMetadataSchema,
		}),
		z.object({
			kind: z.literal("token_subject"),
			userId: IdSchema,
			tenantId: IdSchema.nullable(),
			request: RequestMetadataSchema,
		}),
	]);
	return {
		systemActorSchema,
		actorContextSchema,
		systemActor(operation: TOperation, origin: SystemOrigin, tenantId: string | null, reason: string, actorUserId: string | null): SystemActorContext<TOperation> {
			return systemActorSchema.parse({ kind: "system", operation, origin: SystemOriginSchema.parse(origin), tenantId, actorUserId, reason });
		},
	};
}

/**
 * The user an actor acts as or on behalf of, or null (an API key, an anonymous caller, background work).
 *
 * **How to use:** `createdByUserId: actingUserId(actor)`.
 * **Where to use:** audit fields and ownership checks.
 * **Design:** pure, exhaustive switch over the actor union.
 */
export function actingUserId<TOperation extends string>(actor: ActorContext<TOperation>): string | null {
	switch (actor.kind) {
		case "user":
		case "token_subject":
			return actor.userId;
		case "system":
			return actor.actorUserId;
		case "api_key":
		case "anonymous":
			return null;
	}
}

/**
 * The actor bound to the tenant its access was just verified for, so a unit of work's RLS session
 * is that tenant's (as the tenant transaction of the same request always was). Only a signed-in user is
 * re-bound; every other actor (an API key is bound to its own tenant) is returned unchanged.
 *
 * **How to use:** `uow.run(actingInTenant(actor, verifiedTenantId), …)`.
 * **Where to use:** right after a tenant guard verified the user's access.
 * **Design:** pure, immutable update (a new actor, never a mutation).
 */
export function actingInTenant<TActor extends ActorContext>(actor: TActor, tenantId: string): TActor {
	return actor.kind === "user" ? { ...actor, tenantId } : actor;
}
