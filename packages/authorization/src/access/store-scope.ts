/**
 * A set of stores a membership or a grant reaches: every store of the tenant (now and later), or an explicit list.
 * Callers never inspect the raw set; they ask {@link covers} / {@link includes}, so "all stores", "these stores" and
 * "no stores" are decided in exactly one place.
 *
 * **How to use:** `StoreScope.all()` or `StoreScope.of(locationIds)`, then `scope.covers(record.locationId)`.
 * **Where to use:** access facts, grant-time delegation checks.
 * **Design:** Immutable value object (Encapsulation); named constructors instead of a public one.
 */
export class StoreScope {
	/**
	 * Holds the scope; use {@link all} or {@link of}.
	 *
	 * **How to use:** not called directly.
	 * **Where to use:** the named constructors.
	 * **Design:** Private constructor (Encapsulation).
	 */
	private constructor(
		private readonly _everyStore: boolean,
		private readonly _locationIds: ReadonlySet<string>,
	) {}

	/**
	 * Every store of the tenant — evaluated at request time, so stores added later are covered.
	 *
	 * **How to use:** `StoreScope.all()`.
	 * **Where to use:** a membership without a store list.
	 * **Design:** Named constructor.
	 */
	public static all(): StoreScope {
		return new StoreScope(true, new Set<string>());
	}

	/**
	 * Exactly these stores (none: an empty scope that covers only tenant-level records).
	 *
	 * **How to use:** `StoreScope.of(["loc-1", "loc-2"])`.
	 * **Where to use:** a membership limited to some stores.
	 * **Design:** Named constructor.
	 */
	public static of(locationIds: Iterable<string>): StoreScope {
		return new StoreScope(false, new Set<string>(locationIds));
	}

	/**
	 * Whether a record at `locationId` is inside the scope. A record with no store (a tenant-level record) is covered by
	 * every scope.
	 *
	 * **How to use:** `scope.covers(target.locationId)`.
	 * **Where to use:** allow paths.
	 * **Design:** Query method (SRP).
	 */
	public covers(locationId: string | undefined): boolean {
		return locationId === undefined || this._everyStore || this._locationIds.has(locationId);
	}

	/**
	 * Whether every store `other` reaches is also reached by this scope (grant-time delegation check).
	 *
	 * **How to use:** `granterScope.includes(grantScope)`.
	 * **Where to use:** before handing out a store-limited grant.
	 * **Design:** Query method (SRP).
	 */
	public includes(other: StoreScope): boolean {
		if (this._everyStore) {
			return true;
		}
		return !other._everyStore && [...other._locationIds].every((locationId: string): boolean => this._locationIds.has(locationId));
	}
}
