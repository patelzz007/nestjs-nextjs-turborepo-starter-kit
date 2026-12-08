import type { BulkDeleteResult, CreateProductInput, PaginatedServiceResult, Product, ProductListQuery, UpdateProductInput } from "@workspace/shared";

import type { ActorContext } from "../../../../platform/application/actor-context";

/**
 * The product use cases, as the port the controllers depend on.
 *
 * What: list, read, create, update (optimistically locked), soft delete, bulk create, bulk delete and restore.
 * Why an abstract class: it is both the contract and the Nest injection token (one `useExisting` binding, no Symbol
 * token or factory provider).
 * How to use: inject it and call `this.products.create(actor, body)`.
 * Where to use: `ProductController`; the implementation is `PrismaProductService` (infrastructure).
 * Principles: dependency inversion, interface segregation and Liskov substitution, as for
 * `SampleCategoryApplicationService`.
 */
export abstract class ProductApplicationService {
	/** One page of live products (offset or keyset), filtered, searched and sorted by the whitelist. */
	public abstract list(actor: ActorContext, query: ProductListQuery): Promise<PaginatedServiceResult<Product>>;

	/** One live product; `NotFoundError` when there is none. */
	public abstract getById(actor: ActorContext, id: string): Promise<Product>;

	/** Creates one product in its category (duplicate sku / slug are refused by the database). */
	public abstract create(actor: ActorContext, input: CreateProductInput): Promise<Product>;

	/** Updates one product at the version the client read: 404 when missing, 409 when another request changed it first. */
	public abstract update(actor: ActorContext, id: string, input: UpdateProductInput): Promise<Product>;

	/** Soft-deletes one live product; 404 when not live. */
	public abstract delete(actor: ActorContext, id: string): Promise<void>;

	/** Creates every product in one transaction (all or nothing), in input order. */
	public abstract createMany(actor: ActorContext, inputs: readonly CreateProductInput[]): Promise<readonly Product[]>;

	/** Soft-deletes every distinct id in one transaction; one missing id fails the whole batch. */
	public abstract deleteMany(actor: ActorContext, ids: readonly string[]): Promise<BulkDeleteResult>;

	/** Brings a soft-deleted product back. */
	public abstract restore(actor: ActorContext, id: string): Promise<Product>;
}
