// ============================================
// prisma/seed/factories/category.factory.ts - demo storefront categories (P-05)
// ============================================

import type { Faker } from "@faker-js/faker";
import { DAY_MS, itemAt } from "@workspace/shared";

import { SeedFactory } from "./seed-factory";
import { slugify } from "./seed-text";

/**
 * The storefront's departments: a taxonomy, so a curated list (a random word is not a department). Categories beyond
 * the list's length are numbered collections of the same departments.
 */
export const DEPARTMENT_NAMES: readonly string[] = [
	"Electronics",
	"Apparel",
	"Home & Kitchen",
	"Beauty & Personal Care",
	"Sports & Outdoors",
	"Toys & Games",
	"Books & Media",
	"Automotive",
	"Health & Wellness",
	"Pet Supplies",
	"Office Supplies",
	"Garden & Outdoor",
	"Jewelry & Watches",
	"Baby",
	"Grocery",
];

/** Share of categories shown in the storefront. */
const ACTIVE_CATEGORY_PROBABILITY = 0.9;

/** Oldest generated category, in days before the factory's `now`. */
const MAX_CATEGORY_AGE_DAYS = 120;

/**
 * One storefront category row, every column filled.
 *
 * **Design:** a read-only value object matching the `SampleCategory` table.
 */
export interface CategorySeedRow {
	readonly id: string;
	readonly name: string;
	readonly slug: string;
	readonly description: string;
	readonly sortOrder: number;
	readonly isActive: boolean;
	readonly createdAt: bigint;
	readonly updatedAt: bigint;
}

/**
 * Storefront categories: the n-th department (then "— Collection 2", 3, … once every department is used), a generated
 * description, a realistic share switched off, and a creation date within the last few months.
 *
 * **How to use:** `new CategoryFactory(sectionFaker("categories"), now, buildCategorySeedId).buildMany(70)`.
 * **Where to use:** the sample-platform seed and the enterprise scenario's categories.
 * **Design:** a {@link SeedFactory} subclass (Template Method hook `buildOne`); the id rule is injected (Strategy).
 */
export class CategoryFactory extends SeedFactory<CategorySeedRow> {
	/**
	 * @param faker the section's seeded faker
	 * @param now the run's "now" (epoch ms)
	 * @param idOf the stable id of the `sequence`-th category
	 */
	public constructor(
		faker: Faker,
		now: number,
		private readonly idOf: (sequence: number) => string,
	) {
		super(faker, now);
	}

	/**
	 * The `sequence`-th category.
	 *
	 * **Design:** the Template Method hook of {@link SeedFactory}.
	 */
	protected buildOne(sequence: number): CategorySeedRow {
		const index = sequence - 1;
		const department = this.departmentAt(index);
		const collection = Math.floor(index / DEPARTMENT_NAMES.length) + 1;
		const name = collection === 1 ? department : `${department} — Collection ${String(collection)}`;
		return {
			id: this.idOf(sequence),
			name,
			slug: slugify(name),
			description: this.faker.lorem.sentence(),
			sortOrder: sequence,
			isActive: this.faker.datatype.boolean(ACTIVE_CATEGORY_PROBABILITY),
			createdAt: BigInt(this.now - this.faker.number.int({ min: 0, max: MAX_CATEGORY_AGE_DAYS }) * DAY_MS),
			updatedAt: BigInt(this.now),
		};
	}

	/**
	 * The department at `index`, cycling through the list.
	 *
	 * **Design:** SRP; uses the shared checked lookup `itemAt` (the index is always in range, the fallback only types it).
	 */
	private departmentAt(index: number): string {
		return itemAt(DEPARTMENT_NAMES, index % DEPARTMENT_NAMES.length, "");
	}
}
