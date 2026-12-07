// ============================================
// prisma/seed/factories/product.factory.ts - generated catalogue products (P-05)
// ============================================

import type { Faker } from "@faker-js/faker";
import { DAY_MS } from "@workspace/shared";

import { SeedFactory } from "./seed-factory";
import { formatCents, padIndex, slugify } from "./seed-text";

/**
 * Words product names are made from: fakers have no product names (FakerPHP neither), so a name combines one of each
 * list; the maker (`brand`) and every other field are generated.
 */
export const PRODUCT_ADJECTIVES: readonly string[] = ["Classic", "Organic", "Premium", "Everyday", "Artisan", "Compact", "Deluxe", "Fresh"];
export const PRODUCT_NOUNS: readonly string[] = [
	"Coffee Beans",
	"Tea Blend",
	"Kaya Jar",
	"Tote Bag",
	"Water Bottle",
	"Snack Box",
	"Gift Card",
	"Travel Mug",
	"Spice Kit",
	"Candle",
];

/** Price range of a generated product, in cents. */
const MIN_PRICE_CENTS = 199;
const MAX_PRICE_CENTS = 49_999;

/** How much more a "compare at" price is, in cents. */
const MIN_COMPARE_AT_MARKUP_CENTS = 100;
const MAX_COMPARE_AT_MARKUP_CENTS = 5_000;

/** Stock and weight ranges. */
const MAX_STOCK_QUANTITY = 500;
const MIN_WEIGHT_GRAMS = 50;
const MAX_WEIGHT_GRAMS = 5_000;

/** Share of products with a "compare at" price, on sale, and featured. */
const COMPARE_AT_PROBABILITY = 0.25;
const ACTIVE_PRODUCT_PROBABILITY = 0.92;
const FEATURED_PRODUCT_PROBABILITY = 0.08;

/** Oldest generated product, in days before the factory's `now`. */
const MAX_PRODUCT_AGE_DAYS = 365;

/**
 * One catalogue product row, every column filled.
 *
 * **Design:** a read-only value object matching the `Product` table (the seed writes it as is).
 */
export interface ProductSeedRow {
	readonly id: string;
	readonly sku: string;
	readonly name: string;
	readonly slug: string;
	readonly shortDescription: string;
	readonly description: string;
	readonly price: string;
	readonly compareAtPrice: string | null;
	readonly stockQuantity: number;
	readonly categoryId: string;
	readonly brand: string;
	readonly weightGrams: number;
	readonly imageUrl: string | null;
	readonly isActive: boolean;
	readonly isFeatured: boolean;
	readonly version: number;
	readonly createdAt: bigint;
	readonly updatedAt: bigint;
}

/**
 * What differs between catalogues (the demo catalogue, the enterprise tenant's): ids, SKUs and categories.
 *
 * **Design:** the variation points of {@link ProductFactory}, injected (Strategy for the id rule; OCP — a new
 * catalogue is new options, not a new factory).
 */
export interface ProductFactoryOptions {
	/** The stable id of the `sequence`-th product (1-based). */
	readonly idOf: (sequence: number) => string;
	/** SKU prefix, e.g. `"SKU"` → `SKU-0001`. */
	readonly skuPrefix: string;
	/** Digits in the SKU's number. */
	readonly skuPadWidth: number;
	/** Categories a product may belong to (one is drawn per product). */
	readonly categoryIds: readonly string[];
}

/**
 * Generated catalogue products: a made-up maker, a two-word name, a catch phrase and a paragraph, a price in whole
 * cents (sometimes with a higher "compare at" price), stock, weight, and active / featured flags at realistic rates.
 *
 * **How to use:** `new ProductFactory(sectionFaker("products"), Date.now(), { idOf, skuPrefix: "SKU", skuPadWidth: 4,
 * categoryIds }).buildMany(volume.products)`.
 * **Where to use:** the products seed, the enterprise dataset, and e2e fixtures that need a product.
 * **Design:** a {@link SeedFactory} subclass (inheritance + polymorphism via `buildOne`); SRP — one aggregate; the
 * catalogue differences are injected options (DIP/OCP). The slug carries the SKU, so two products drawing the same
 * name never collide on the unique slug.
 */
export class ProductFactory extends SeedFactory<ProductSeedRow> {
	/**
	 * @param faker the section's seeded faker
	 * @param now the run's "now" (epoch ms): `updatedAt`, and `createdAt` counts back from it
	 * @param options the catalogue's ids, SKUs and categories
	 */
	public constructor(
		faker: Faker,
		now: number,
		private readonly options: ProductFactoryOptions,
	) {
		super(faker, now);
	}

	/**
	 * The `sequence`-th product; draws in a fixed order, so a seed always gives the same catalogue.
	 *
	 * **Design:** the Template Method hook of {@link SeedFactory}.
	 */
	protected buildOne(sequence: number): ProductSeedRow {
		const { faker } = this;
		const sku = `${this.options.skuPrefix}-${padIndex(sequence, this.options.skuPadWidth)}`;
		const brand = faker.company.name();
		const name = `${faker.helpers.arrayElement(PRODUCT_ADJECTIVES)} ${faker.helpers.arrayElement(PRODUCT_NOUNS)}`;
		const priceCents = faker.number.int({ min: MIN_PRICE_CENTS, max: MAX_PRICE_CENTS });
		const hasCompareAt = faker.datatype.boolean(COMPARE_AT_PROBABILITY);
		const compareAtCents = priceCents + faker.number.int({ min: MIN_COMPARE_AT_MARKUP_CENTS, max: MAX_COMPARE_AT_MARKUP_CENTS });
		return {
			id: this.options.idOf(sequence),
			sku,
			name,
			slug: `${slugify(name)}-${sku.toLowerCase()}`,
			shortDescription: faker.company.catchPhrase(),
			description: faker.lorem.paragraph(),
			price: formatCents(priceCents),
			compareAtPrice: hasCompareAt ? formatCents(compareAtCents) : null,
			stockQuantity: faker.number.int({ min: 0, max: MAX_STOCK_QUANTITY }),
			categoryId: faker.helpers.arrayElement(this.options.categoryIds),
			brand,
			weightGrams: faker.number.int({ min: MIN_WEIGHT_GRAMS, max: MAX_WEIGHT_GRAMS }),
			imageUrl: null,
			isActive: faker.datatype.boolean(ACTIVE_PRODUCT_PROBABILITY),
			isFeatured: faker.datatype.boolean(FEATURED_PRODUCT_PROBABILITY),
			version: 0,
			createdAt: BigInt(this.now - faker.number.int({ min: 0, max: MAX_PRODUCT_AGE_DAYS }) * DAY_MS),
			updatedAt: BigInt(this.now),
		};
	}
}
