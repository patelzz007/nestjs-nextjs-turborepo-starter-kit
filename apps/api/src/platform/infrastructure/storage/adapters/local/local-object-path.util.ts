import { isAbsolute, resolve, sep } from "node:path";

/** A container is one directory name: lowercase letters, digits, dot, dash, underscore — never "." or "..". */
const CONTAINER_PATTERN = /^[a-z0-9][a-z0-9._-]{0,62}$/;
/** Object keys are "/"-separated segments; characters that alter path resolution are refused outright. */
const FORBIDDEN_KEY_CHARACTERS = /[\\\0]/;
const MAX_OBJECT_KEY_LENGTH = 1_024;
const RELATIVE_SEGMENTS: ReadonlySet<string> = new Set<string>([".", ".."]);

/** The requested container/key cannot be mapped to a file inside the storage root. */
export class InvalidLocalObjectPathError extends Error {
	public constructor(reason: string) {
		super(`Invalid local object path: ${reason}`);
		this.name = "InvalidLocalObjectPathError";
	}
}

/**
 * Maps `container` + object `key` to an absolute file path that is guaranteed
 * to sit inside `root`. Validation is structural (every segment checked) and
 * then re-verified on the resolved path, so neither "..", absolute keys,
 * backslashes, NUL bytes, nor an empty segment can escape the root.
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
