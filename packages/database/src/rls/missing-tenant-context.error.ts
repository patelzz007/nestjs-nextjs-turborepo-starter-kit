/**
 * A database call ran outside any tenant or system-operation context — row-level security would hide every row, so
 * the call is refused instead.
 *
 * **How to use:** let it fail; wrap background work in a system-operation context.
 * **Where to use:** thrown by the RLS pool and transaction runner.
 * **Design:** a typed programming error (fail fast, never run unscoped).
 */
export class MissingTenantContextError extends Error {
	/**
	 * Says which context was missing.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** RLS plumbing.
	 * **Design:** typed error constructor with a default message.
	 */
	public constructor(message = "Database access requires an explicit tenant or system operation context") {
		super(message);
		this.name = "MissingTenantContextError";
	}
}
