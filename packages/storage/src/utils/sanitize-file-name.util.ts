/** The longest file name kept; longer names are cut (most file systems allow 255 bytes). */
const FILE_NAME_MAX_LENGTH = 200;

/** The name given to an upload whose name is nothing but unsafe characters. */
const FALLBACK_FILE_NAME = "document";

/**
 * Strip path segments and unsafe characters from an uploaded file name.
 *
 * **How to use:** `const name = sanitizeFileName(upload.originalname)`.
 * **Where to use:** before a client-supplied name is stored or put in a `Content-Disposition` header.
 * **Design:** pure allowlist sanitiser (no path traversal, never empty).
 */
export function sanitizeFileName(fileName: string): string {
	const baseName = fileName.replace(/^.*[/\\]/u, "");
	const sanitized = baseName.replace(/[^\w.\-() ]+/g, "_").trim();
	if (sanitized.length === 0) {
		return FALLBACK_FILE_NAME;
	}
	return sanitized.slice(0, FILE_NAME_MAX_LENGTH);
}
