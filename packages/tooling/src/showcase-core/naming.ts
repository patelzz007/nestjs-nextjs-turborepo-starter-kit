// The naming rules every showcase generator shares: how a component's kebab-case
// slug becomes a TypeScript name, and how a component's feature labels become
// anchors that are unique on its page.
//
// **Design:** pure functions with no I/O (Single Responsibility: naming only).
// The app's own anchor rule is passed in (Dependency Inversion), so the web
// (apps/admin) and the mobile (apps/mobile) showcases share this code while each
// keeps its own slug convention.

/**
 * `data-grid` → `DataGrid`: the TypeScript name of a kebab-case slug.
 *
 * **Design:** a pure function (no state, no I/O), so every generator names its
 * generated exports the same way.
 *
 * **How to use:** `pascalCaseOf("data-grid")` returns `"DataGrid"`.
 *
 * **Where to use:** naming a generated component or import binding after its
 * showcase folder (`<Slug>Features`, the API reference's primary component).
 */
export function pascalCaseOf(kebab: string): string {
	return kebab
		.split("-")
		.map((part: string): string => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
		.join("");
}

/**
 * Anchors for `labels`, made unique within one component (`basic`, `basic-2`).
 *
 * **Design:** Dependency Inversion — the app hands in its own `anchorOf` rule,
 * so this function only owns the de-duplication.
 *
 * **How to use:** `uniqueAnchors(["Basic", "Basic"], anchorOf)` returns
 * `["basic", "basic-2"]`.
 *
 * **Where to use:** reading a component's feature manifest, so two features with
 * the same label still get their own link target.
 */
export function uniqueAnchors(labels: readonly string[], anchorOf: (label: string) => string): string[] {
	const seen = new Map<string, number>();
	return labels.map((label: string): string => {
		const base = anchorOf(label);
		const count = (seen.get(base) ?? 0) + 1;
		seen.set(base, count);
		return count === 1 ? base : `${base}-${String(count)}`;
	});
}
