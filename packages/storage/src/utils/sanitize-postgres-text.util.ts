/**
 * `value` without NUL (0x00) characters — PostgreSQL text/varchar columns reject them — cut to `maxLength`.
 *
 * **How to use:** `originalName: sanitizePostgresText(upload.originalName, FILE_NAME_MAX_LENGTH)`.
 * **Where to use:** before writing client-supplied text (file names, metadata) to a text column.
 * **Design:** pure sanitiser (never throws: bad bytes are dropped, long text is cut).
 */
export function sanitizePostgresText(value: string, maxLength: number): string {
	let sanitized = "";
	for (const char of value) {
		if (char.charCodeAt(0) !== 0) {
			sanitized += char;
		}
	}
	if (sanitized.length <= maxLength) {
		return sanitized;
	}
	return sanitized.slice(0, maxLength);
}
