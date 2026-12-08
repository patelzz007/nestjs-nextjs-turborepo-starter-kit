/**
 * One page of rows (or entities) before the service adds the page size: what `fetchListPage` returns and
 * `toPaginatedServiceResult` turns into the response shape.
 *
 * The generic repository engine (`BaseRepository`, its ports and delegate types) was removed on 2026-12-08
 * (architecture simplification, finding F1): services now call Prisma inside their transaction and reuse the list
 * helpers directly.
 */
export interface RepositoryListResult<TEntity> {
	readonly items: readonly TEntity[];
	readonly total: number;
	readonly page: number;
	readonly totalPages: number;
	readonly nextCursor: string | null;
	readonly hasNext: boolean;
	readonly hasPrevious: boolean;
	/** `total` is a lower bound: the list counts at most its `countCap` rows (enhancement 2.3). */
	readonly totalIsCapped?: boolean;
}
