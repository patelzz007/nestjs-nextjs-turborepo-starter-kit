import type {
	BulkDeleteResult,
	CreateSampleCategoryInput,
	PaginatedServiceResult,
	SampleCategory,
	SampleCategoryListQuery,
	UpdateSampleCategoryInput,
} from "@workspace/shared";

import type { ActorContext } from "../../../../platform/application/actor-context";

/**
 * The sample-category use cases, as the port the controllers depend on.
 *
 * What: list, read, create, update (optimistically locked), soft delete with its products, bulk create, bulk delete
 * and restore. Every method takes the acting user first.
 * Why an abstract class: it is both the contract and the Nest injection token, so the module binds the Prisma
 * adapter with one `useExisting` line — no Symbol token and no factory provider (architecture simplification, step 3).
 * How to use: inject it (`constructor(private readonly categories: SampleCategoryApplicationService)`) and call
 * `this.categories.update(actor, id, body)`.
 * Where to use: `SampleCategoryController`; the implementation is `PrismaSampleCategoryService` (infrastructure).
 * Principles: dependency inversion (presentation depends on this abstraction, not on Prisma); interface
 * segregation (only the catalog's sample-category use cases); Liskov substitution (any implementation, such as a
 * test double, must keep the documented errors).
 */
export abstract class SampleCategoryApplicationService {
	/** One page of live categories (offset or keyset), filtered, searched and sorted by the whitelist. */
	public abstract list(actor: ActorContext, query: SampleCategoryListQuery): Promise<PaginatedServiceResult<SampleCategory>>;

	/** One live category; `NotFoundError` when there is none. */
	public abstract getById(actor: ActorContext, id: string): Promise<SampleCategory>;

	/** Creates one category (a duplicate slug is refused by the database). */
	public abstract create(actor: ActorContext, input: CreateSampleCategoryInput): Promise<SampleCategory>;

	/** Updates one category at the version the client read: 404 when missing, 409 when another request changed it first. */
	public abstract update(actor: ActorContext, id: string, input: UpdateSampleCategoryInput): Promise<SampleCategory>;

	/** Soft-deletes one live category and its live products together; 404 when not live. */
	public abstract delete(actor: ActorContext, id: string): Promise<void>;

	/** Creates every category in one transaction (all or nothing), in input order. */
	public abstract createMany(actor: ActorContext, inputs: readonly CreateSampleCategoryInput[]): Promise<readonly SampleCategory[]>;

	/** Soft-deletes every distinct id in one transaction; one missing id fails the whole batch. */
	public abstract deleteMany(actor: ActorContext, ids: readonly string[]): Promise<BulkDeleteResult>;

	/** Restores a deleted category with exactly the products deleted with it; a live one is returned unchanged. */
	public abstract restore(actor: ActorContext, id: string): Promise<SampleCategory>;
}
