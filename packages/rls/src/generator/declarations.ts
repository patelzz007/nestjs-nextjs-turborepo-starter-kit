/**
 * How a public kit package's declarations join the app's (packages plan R5, R6, R10).
 *
 * A package that owns tables ships, beside its model fragment (R4), its table policies, system-operation registry
 * entries, withheld privileges, change-capture list, catalogue resources and seed builders. The app keeps ONE set of
 * each declaration and ONE generator, so the package's entries are combined into the app's maps here, by name of
 * the source, never by a bare object spread: a spread would let a package silently replace an app entry (or another
 * package's) for the same table, and that table's RLS would change without anyone deciding it.
 *
 * Usage, when the first table-owning package arrives (phase 5):
 *
 *   export const APP_RUNTIME_WITHHELD_PRIVILEGES = combineDeclarations([
 *     { source: "app", entries: APP_WITHHELD },
 *     { source: "@kit/webhook", entries: WEBHOOK_WITHHELD_PRIVILEGES },
 *   ]);
 *
 * The app's typecheck still proves every entry's shape: each source is typed with the app's own declaration types.
 */

/** One source of declarations: who declares them, and the entries by key (a table, an operation, a resource). */
export interface DeclarationSource<Key extends string, Value> {
	readonly source: string;
	readonly entries: Readonly<Partial<Record<Key, Value>>>;
}

/**
 * Thrown when two sources declare the same key: the message names the key and both sources.
 *
 * **How to use:** `expect(() => combineDeclarations(sources)).toThrow(DuplicateDeclarationError)`.
 * **Where to use:** wherever declarations from several packages are combined.
 * **Design:** named error type (callers branch on the type, not the message).
 */
export class DuplicateDeclarationError extends Error {
	/**
	 * Builds the message from the key and its two declaring sources.
	 *
	 * **How to use:** `throw new DuplicateDeclarationError(key, firstSource, secondSource)`.
	 * **Where to use:** {@link combineDeclarations}.
	 * **Design:** plain `Error` subclass (Liskov-safe).
	 */
	public constructor(key: string, first: string, second: string) {
		super(`${key} is declared by both ${first} and ${second}: one source owns each entry (packages plan R5)`);
		this.name = "DuplicateDeclarationError";
	}
}

/**
 * Every source's entries in one map; a key declared by two sources throws {@link DuplicateDeclarationError}.
 *
 * **How to use:** `combineDeclarations([{ source: "app", entries: APP }, { source: "@kit/webhook", entries: WEBHOOK }])`.
 * **Where to use:** the app's declaration maps that packages contribute to.
 * **Design:** explicit merge with ownership tracking (no silent override, unlike an object spread).
 */
export function combineDeclarations<Key extends string, Value>(sources: readonly DeclarationSource<Key, Value>[]): Readonly<Partial<Record<Key, Value>>> {
	const owners = new Map<string, string>();
	const combined: Partial<Record<Key, Value>> = {};
	for (const { source, entries } of sources) {
		for (const [key, value] of Object.entries<Value | undefined>(entries)) {
			const owner = owners.get(key);
			if (owner !== undefined) {
				throw new DuplicateDeclarationError(key, owner, source);
			}
			owners.set(key, source);
			Object.assign(combined, { [key]: value });
		}
	}
	return combined;
}
