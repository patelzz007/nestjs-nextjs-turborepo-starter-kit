// ============================================
// local/local-object-path.ts — maps a container + object key to a file that cannot leave the storage root
// ============================================
// Design: pure functions + one error type (SRP: path confinement only). Two independent checks — structural (every
// segment) and on the resolved path — so loosening one never opens a path traversal.

import { isAbsolute, resolve, sep } from "node:path";

/** A container is one directory name: lowercase letters, digits, dot, dash, underscore — never "." or "..". */
const CONTAINER_PATTERN = /^[a-z0-9][a-z0-9._-]{0,62}$/;
/** Object keys are "/"-separated segments; characters that alter path resolution are refused outright. */
const FORBIDDEN_KEY_CHARACTERS = /[\\\0]/;
/** The longest object key accepted (S3's own limit, so a key valid here is valid on every provider). */
const MAX_OBJECT_KEY_LENGTH = 1_024;
/** Segments that move up or stay in place instead of naming a child. */
const RELATIVE_SEGMENTS: ReadonlySet<string> = new Set<string>([".", ".."]);

/**
 * The requested container / key cannot be mapped to a file inside the storage root.
 *
 * **How to use:** `catch (error) { if (error instanceof InvalidLocalObjectPathError) … }`.
 * **Where to use:** callers that turn a refused path into a client error.
 * **Design:** Typed error (a caller tells it apart from a filesystem failure).
 */
export class InvalidLocalObjectPathError extends Error {
	/**
	 * Names the refused part in the message.
	 *
	 * **How to use:** `throw new InvalidLocalObjectPathError("object key")`.
	 * **Where to use:** {@link resolveLocalObjectPath} and {@link assertStrictlyInsideRoot}.
	 * **Design:** carries only the refused part's name, never the path itself (it may be attacker-chosen).
	 */
	public constructor(reason: string) {
		super(`Invalid local object path: ${reason}`);
		this.name = "InvalidLocalObjectPathError";
	}
}

/**
 * Maps `container` + object `key` to an absolute file path that is guaranteed to sit inside `root`. Validation is
 * structural (every segment checked) and then re-verified on the resolved path, so neither "..", absolute keys,
 * backslashes, NUL bytes, nor an empty segment can escape the root.
 *
 * **How to use:** `const file = resolveLocalObjectPath(root, locator.container, locator.path);` — throws
 * {@link InvalidLocalObjectPathError} when the pair cannot be mapped.
 * **Where to use:** before every filesystem call of a local-disk storage driver.
 * **Design:** Guard clause chain (fail fast), defence in depth via {@link assertStrictlyInsideRoot}.
 */
export function resolveLocalObjectPath(root: string, container: string, key: string): string {
	if (!CONTAINER_PATTERN.test(container) || RELATIVE_SEGMENTS.has(container)) {
		throw new InvalidLocalObjectPathError("container name");
	}
	if (key.length === 0 || key.length > MAX_OBJECT_KEY_LENGTH || FORBIDDEN_KEY_CHARACTERS.test(key) || isAbsolute(key)) {
		throw new InvalidLocalObjectPathError("object key");
	}
	const segments = key.split("/");
	if (segments.some((segment: string): boolean => segment.length === 0 || RELATIVE_SEGMENTS.has(segment))) {
		throw new InvalidLocalObjectPathError("object key segment");
	}

	const absoluteRoot = resolve(root);
	return assertStrictlyInsideRoot(absoluteRoot, resolve(absoluteRoot, container, ...segments));
}

/**
 * The second check, on the resolved path: `absolutePath` must lie strictly inside `absoluteRoot` (not be the root, nor
 * outside it). The structural checks above already guarantee it; this holds even if they are ever loosened.
 *
 * **How to use:** `assertStrictlyInsideRoot(resolve(root), resolvedPath)` — returns the path, or throws.
 * **Where to use:** after resolving any path built from caller-supplied parts.
 * **Design:** Pure guard (SRP), returns its input so it composes in an expression.
 */
export function assertStrictlyInsideRoot(absoluteRoot: string, absolutePath: string): string {
	// Inside means below the root's own folder: the root itself, a sibling sharing its name's prefix, and anything on
	// another drive all fail this one test.
	const rootFolder = absoluteRoot.endsWith(sep) ? absoluteRoot : `${absoluteRoot}${sep}`;
	if (!absolutePath.startsWith(rootFolder)) {
		throw new InvalidLocalObjectPathError("resolved outside the storage root");
	}
	return absolutePath;
}
