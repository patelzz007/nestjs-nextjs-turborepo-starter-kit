/** One allowed route: its method and the end of its template (so versioned prefixes like `/api/v1` match). */
export interface RouteSuffixRule {
	readonly method: string;
	readonly pathSuffix: string;
}

/** One allowed family of routes the suffix rules can't express (`GET /files/:id`). */
export type RoutePredicate = (method: string, template: string) => boolean;

/**
 * A list of routes, decided on the method and the route TEMPLATE the server dispatched to — never the raw URL, whose
 * query or `#` fragment the caller controls. No template (no route matched) is never allowed.
 *
 * **How to use:** `new RouteAllowlist(rules, predicates).allows(request.method, routeTemplateOf(request))`.
 * **Where to use:** restricted-session guards and any other "only these routes" decision.
 * **Design:** Value object (Encapsulation, immutable); rules and predicates are data the product supplies (OCP).
 */
export class RouteAllowlist {
	/**
	 * Holds the rules and predicates.
	 *
	 * **How to use:** `new RouteAllowlist([{ method: "GET", pathSuffix: "/auth/me" }], [isFileRead])`.
	 * **Where to use:** once per list, at module load.
	 * **Design:** Constructor of an immutable value object.
	 */
	public constructor(
		private readonly _rules: readonly RouteSuffixRule[],
		private readonly _predicates: readonly RoutePredicate[] = [],
	) {}

	/**
	 * Whether the method (any case) and template are on the list.
	 *
	 * **How to use:** `allowlist.allows(request.method, template)`.
	 * **Where to use:** guards.
	 * **Design:** Query method (SRP).
	 */
	public allows(method: string, template: string | undefined): boolean {
		if (template === undefined) {
			return false;
		}
		const upper = method.toUpperCase();
		return (
			this._predicates.some((predicate: RoutePredicate): boolean => predicate(upper, template)) ||
			this._rules.some((rule: RouteSuffixRule): boolean => upper === rule.method && template.endsWith(rule.pathSuffix))
		);
	}
}
