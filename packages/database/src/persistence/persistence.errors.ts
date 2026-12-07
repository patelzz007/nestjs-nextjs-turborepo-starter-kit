// ============================================
// persistence.errors.ts — what a repository can refuse, as typed errors the exception filter maps
// ============================================
// Design: each error extends the matching `@kit/core` application error (Liskov: a `ResourceNotFoundError` IS a
// `NotFoundError`, so the filter answers 404 without knowing this kit).

import { ConflictError, NotFoundError, ValidationError } from "@kit/core";

/**
 * 404 — the repository could not find the (non-deleted) row it was asked to act on.
 *
 * **How to use:** `throw new ResourceNotFoundError(id)` from a repository.
 * **Where to use:** repositories acting on one row by id.
 * **Design:** a specialised `NotFoundError` carrying the id (the caller's own input, so echoing it is safe).
 */
export class ResourceNotFoundError extends NotFoundError {
	public readonly resourceId: string;

	/**
	 * Carries the id the caller asked for.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** repositories.
	 * **Design:** typed error constructor.
	 */
	public constructor(resourceId: string) {
		// The id is the caller's own input, so echoing it back is safe.
		super({ message: "The requested resource was not found.", details: { resourceId } });
		this.resourceId = resourceId;
	}
}

/**
 * 409 — the row exists but the conditional update matched nothing: another
 * request changed it after the caller read it (stale `version`). The client
 * reloads the resource and retries with the current version.
 *
 * **How to use:** `throw new ConcurrentModificationError(id)` when an optimistic-lock update changed 0 rows.
 * **Where to use:** repositories using a `version` column.
 * **Design:** a specialised `ConflictError` (optimistic concurrency).
 */
export class ConcurrentModificationError extends ConflictError {
	public readonly resourceId: string;

	/**
	 * Carries the id of the row that changed underneath.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** repositories.
	 * **Design:** typed error constructor.
	 */
	public constructor(resourceId: string) {
		super({ message: "The resource was changed by another request. Reload it and try again.", details: { resourceId } });
		this.resourceId = resourceId;
	}
}

/**
 * A repository was called in a way its configuration forbids (e.g. `softDelete`
 * on a hard-delete repository, or cascade ports missing). This is a programming
 * error, not a client error — the global exception filter answers 500
 * INTERNAL_ERROR and logs the message server-side.
 *
 * **How to use:** thrown by the base repository; fix the wiring when you see it.
 * **Where to use:** base repository guards.
 * **Design:** a typed programming error (fail fast).
 */
export class RepositoryMisconfiguredError extends Error {
	/**
	 * Says what is misconfigured.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** base repository guards.
	 * **Design:** typed error constructor.
	 */
	public constructor(message: string) {
		super(message);
		this.name = "RepositoryMisconfiguredError";
	}
}

/**
 * 400 — the list `cursor` is malformed, stale, or combined with a non-default sort.
 *
 * **How to use:** thrown by keyset decoding.
 * **Where to use:** cursor-paginated lists.
 * **Design:** a specialised `ValidationError` with a `cursor` issue.
 */
export class InvalidListCursorError extends ValidationError {
	/**
	 * Reports the cursor issue.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** keyset decoding.
	 * **Design:** typed error constructor.
	 */
	public constructor(message: string) {
		super({ message, details: { issues: [{ path: "cursor", message, code: "invalid_cursor" }] } });
	}
}

/**
 * 400 — the resource only supports offset (`page`) pagination.
 *
 * **How to use:** thrown when a cursor is sent to an offset-only list.
 * **Where to use:** list pagination.
 * **Design:** a specialised `ValidationError` with a `cursor` issue.
 */
export class CursorPaginationUnsupportedError extends ValidationError {
	/**
	 * Reports that only `page` pagination is supported.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** list pagination.
	 * **Design:** typed error constructor.
	 */
	public constructor() {
		const message = "This list does not support cursor pagination; paginate with `page`.";
		super({ message, details: { issues: [{ path: "cursor", message, code: "cursor_unsupported" }] } });
	}
}
