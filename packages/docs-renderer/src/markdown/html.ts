/** Characters that must be escaped in HTML text and double-quoted attribute values. */
const HTML_ESCAPES: Readonly<Record<string, string>> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
	"'": "&#39;",
};

/** Escapes a string for safe use as HTML text or a double-quoted attribute value. */
export function escapeHtml(value: string): string {
	// `&` first, so the entities the later replacements add are not escaped again.
	return Object.entries(HTML_ESCAPES).reduce((escaped, [character, entity]) => escaped.replaceAll(character, entity), value);
}
