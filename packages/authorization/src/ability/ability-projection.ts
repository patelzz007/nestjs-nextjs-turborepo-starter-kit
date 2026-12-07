import type { PermissionPair } from "../access/access-model";

// The projection needs nothing from CASL: its rules are plain `{ action, subject }` objects (structurally CASL's raw
// rules for any concrete vocabulary) and its check reads only `can(action, subject)`. Building the ability
// (`new Ability(abilityRules(…))`) stays in the apps' ability providers, so CASL loads only where one is mounted.

/** One unconditional rule: the subject may do the action. */
export interface AbilityRule<TAction extends string, TResource extends string> {
	readonly action: TAction;
	readonly subject: TResource;
}

/**
 * What a permission check reads from an ability (a CASL `Ability` fits).
 *
 * **Design:** Port (ISP) — only `can`.
 */
export interface PermissionChecker<TAction extends string, TResource extends string> {
	can(action: TAction, subject: TResource): boolean;
}

/**
 * How a product's capability slugs map to permissions, for one namespace of slugs (`platform:` or `merchant:`).
 *
 * **Design:** Port (DIP) — the slug grammar and catalogue are the product's.
 */
export interface CapabilityProjection<TSlug extends string, TAction extends string, TResource extends string> {
	/** The slug prefix of this namespace; other slugs are ignored. */
	readonly prefix: string;
	/** The catalogue permission behind a slug, or null for an unknown slug (it then grants nothing). */
	permissionOf(slug: TSlug): PermissionPair<TResource, TAction> | null;
}

/**
 * The ability's rules: one unconditional `can` per known slug of the namespace. A PROJECTION of what the server
 * already decided, never a second policy engine: no conditions — ownership, shares and store scope are never
 * re-implemented in the browser; the server checks every request again.
 *
 * **How to use:** `new Ability(abilityRules(session.capabilities, PLATFORM_PROJECTION))`.
 * **Where to use:** the apps' ability providers, to show or hide UI.
 * **Design:** Pure function over a port (DIP).
 */
export function abilityRules<TSlug extends string, TAction extends string, TResource extends string>(
	capabilities: readonly TSlug[],
	projection: CapabilityProjection<TSlug, TAction, TResource>,
): AbilityRule<TAction, TResource>[] {
	return capabilities
		.filter((slug: TSlug): boolean => slug.startsWith(projection.prefix))
		.flatMap((slug: TSlug): AbilityRule<TAction, TResource>[] => {
			const permission = projection.permissionOf(slug);
			return permission === null ? [] : [{ action: permission.action, subject: permission.resource }];
		});
}

/**
 * Whether the ability allows the permission behind a capability slug (an unknown slug: never).
 *
 * **How to use:** `abilityAllowsCapability(ability, slug, projection.permissionOf)`.
 * **Where to use:** UI gates that hold a slug rather than a permission.
 * **Design:** Pure function; the slug lookup is the product's (DIP), the ability a port (ISP).
 */
export function abilityAllowsCapability<TSlug extends string, TAction extends string, TResource extends string>(
	ability: PermissionChecker<TAction, TResource>,
	slug: TSlug,
	permissionOf: (slug: TSlug) => PermissionPair<TResource, TAction> | null,
): boolean {
	const permission = permissionOf(slug);
	return permission !== null && ability.can(permission.action, permission.resource);
}
