/**
 * Parses the `{…}` range part of a code fence's meta string —
 * ` ```ts {2-4,7} ` → `[2, 3, 4, 7]`. Malformed parts are skipped.
 *
 * **How to use:** `parseHighlightLines(meta)`.
 * **Where to use:** the code-block plugin.
 * **Design:** a lenient parser (bad input highlights nothing rather than failing the build).
 */
export function parseHighlightLines(meta: string): readonly number[] {
	const braces = /\{(?<spec>[^}]*)\}/.exec(meta);
	if (braces === null) {
		return [];
	}
	const lines: number[] = [];
	// The spec group always matches once the braces did; `join` reads it as a string.
	for (const rawPart of [braces.groups?.spec].join("").split(",")) {
		const part = rawPart.trim();
		const range = /^(?<start>\d+)-(?<end>\d+)$/.exec(part);
		if (range !== null) {
			for (let line = Number(range.groups?.start); line <= Number(range.groups?.end); line += 1) {
				lines.push(line);
			}
		} else if (/^\d+$/.test(part)) {
			lines.push(Number(part));
		}
	}
	return lines;
}

/**
 * Reads a `title="…"` from a fence meta string (shown in the code block header).
 *
 * **How to use:** `parseCodeTitle('title="main.ts" {2}')` → `"main.ts"`.
 * **Where to use:** the code-block plugin.
 * **Design:** named regex group (no index reads).
 */
export function parseCodeTitle(meta: string): string | null {
	const match = /title="(?<title>[^"]*)"/.exec(meta);
	return match?.groups?.title ?? null;
}

/**
 * Reads a `name="…"` attribute from a fence meta string (` ```image-resize width="480" `);
 * `null` when absent. `name` is a fixed attribute word, never reader input.
 *
 * **How to use:** `parseFenceAttribute(meta, "width")`.
 * **Where to use:** the media-embed fences.
 * **Design:** generic attribute reader (OCP: a new fence attribute needs no new parser).
 */
export function parseFenceAttribute(meta: string, name: string): string | null {
	const match = new RegExp(`(?:^|\\s)${name}="(?<value>[^"]*)"`).exec(meta);
	return match?.groups?.value ?? null;
}
