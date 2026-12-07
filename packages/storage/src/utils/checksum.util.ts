/**
 * Convert a lowercase hex SHA-256 digest to the base64 form S3 expects in checksum headers.
 *
 * **How to use:** `ChecksumSHA256: sha256HexToBase64(file.sha256)`.
 * **Where to use:** S3 requests that carry a checksum.
 * **Design:** pure encoding conversion.
 */
export function sha256HexToBase64(hexDigest: string): string {
	return Buffer.from(hexDigest, "hex").toString("base64");
}

/**
 * Convert an S3 `ChecksumSHA256` header value (base64) to lowercase hex for API contracts.
 *
 * **How to use:** `sha256: sha256Base64ToHex(head.ChecksumSHA256)`.
 * **Where to use:** reading S3 responses.
 * **Design:** pure encoding conversion (the inverse of {@link sha256HexToBase64}).
 */
export function sha256Base64ToHex(base64Digest: string): string {
	return Buffer.from(base64Digest, "base64").toString("hex");
}
