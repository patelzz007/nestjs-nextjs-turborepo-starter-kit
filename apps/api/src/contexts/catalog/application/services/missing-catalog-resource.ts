import { NotFoundError } from "@kit/core";
import { ConcurrentModificationError, ResourceNotFoundError } from "@kit/database";

/**
 * The 404 a catalog read or update returns for an id with no live row (same client message as before the refactor).
 *
 * Principle: one factory for the error, so every catalog use case answers a missing id the same way (DRY).
 *
 * @param id - The id that was asked for.
 * @returns The error to throw.
 */
export function missingCatalogResource(id: string): NotFoundError {
	return new NotFoundError({ message: "The requested resource was not found.", details: { resourceId: id } });
}

/**
 * Why a conditional, versioned update matched no row: the row is gone (404), or it is still there and another
 * request changed it first (409).
 *
 * Where: the catalog services' update, after `updateManyAndReturn` returned nothing.
 * Principle: one decision in one place for both catalog resources (DRY).
 *
 * @param live - The live row read after the failed update, or `null` when there is none.
 * @param id - The id that was updated.
 * @returns The error to throw.
 */
export function missingOrStale(live: object | null, id: string): ResourceNotFoundError | ConcurrentModificationError {
	return live === null ? new ResourceNotFoundError(id) : new ConcurrentModificationError(id);
}
