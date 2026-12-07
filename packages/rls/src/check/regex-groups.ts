/**
 * Thrown when a pattern's match lacks a named group the code reads: the pattern and the code disagree.
 *
 * **How to use:** `expect(() => namedGroup(match, "absent")).toThrow(MissingRegexGroupError)`.
 * **Where to use:** surfaces from {@link namedGroup}; callers rarely catch it (it is a programming error).
 * **Design:** named error type.
 */
export class MissingRegexGroupError extends Error {
	/**
	 * Names the missing group in the message.
	 *
	 * **How to use:** `throw new MissingRegexGroupError("name")`.
	 * **Where to use:** {@link namedGroup}.
	 * **Design:** plain `Error` subclass (Liskov-safe).
	 */
	public constructor(name: string) {
		super(`The match has no group "${name}": the pattern and the code that reads it disagree`);
		this.name = "MissingRegexGroupError";
	}
}

/**
 * The text a named group captured. Every pattern this package reads declares its groups as required.
 *
 * **How to use:** `const table = namedGroup(match, "table")`.
 * **Where to use:** every regex read in this package (no numeric indices, no `?? ""`).
 * **Design:** fail-fast accessor (a pattern/code mismatch throws instead of yielding an empty string).
 */
export function namedGroup(match: RegExpMatchArray, name: string): string {
	const value = match.groups?.[name];
	if (value === undefined) {
		throw new MissingRegexGroupError(name);
	}
	return value;
}
