/**
 * A `data-*` attribute the caller KNOWS the element carries: one shared handler reads which entry an element stands
 * for from the attribute its own render set. A missing attribute is a broken invariant, so it throws rather than
 * letting the handler skip work silently. `name` is the dataset key (`url` for `data-url`).
 */
export function requireDataAttribute(element: HTMLElement, name: string): string {
	const value = element.dataset[name];
	if (value === undefined) {
		throw new Error(`The element has no data-${name} attribute`);
	}
	return value;
}
