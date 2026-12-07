import type { Faker } from "@faker-js/faker";
import { DAY_MS } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { CategoryFactory, DEPARTMENT_NAMES } from "../factories/category.factory";
import { PRODUCT_ADJECTIVES, PRODUCT_NOUNS, ProductFactory, type ProductFactoryOptions } from "../factories/product.factory";
import { buildCategorySeedId, buildCategorySeedRows, CATEGORY_SEED_COUNT, categorySeedIds } from "../sample-platform";
import { SeedFactory } from "../factories/seed-factory";
import { formatCents, padIndex, slugify } from "../factories/seed-text";
import { buildProductSeedId, buildProductSeedRows, PRODUCT_SEED_COUNT } from "../products";
import { seedFaker } from "../seed-faker";

const NOW = Date.UTC(2026, 11, 5);

/** The seed's own faker (en_MY) for one section label. */
function faker(label: string): Faker {
	return seedFaker(1, label);
}

/** A factory whose rows are just their sequence, to test the base class alone. */
class SequenceFactory extends SeedFactory<number> {
	protected buildOne(sequence: number): number {
		return sequence;
	}
}

describe("SeedFactory", () => {
	it("numbers rows from 1 and builds them in order", () => {
		expect(new SequenceFactory(faker("x"), NOW).buildMany(3)).toStrictEqual([1, 2, 3]);
		expect(new SequenceFactory(faker("x"), NOW).buildMany(0)).toStrictEqual([]);
	});

	it.each([0, -1, 1.5])("refuses the sequence %s", (sequence: number) => {
		expect(() => new SequenceFactory(faker("x"), NOW).build(sequence)).toThrow(RangeError);
	});
});

describe("seed text", () => {
	it("slugs names, spelling out ampersands", () => {
		expect(slugify("  Tea & Toast!! Co. ")).toBe("tea-and-toast-co");
	});

	it("pads numbers and formats whole cents", () => {
		expect(padIndex(7, 4)).toBe("0007");
		expect(formatCents(1299)).toBe("12.99");
		expect(formatCents(5)).toBe("0.05");
	});
});

describe("ProductFactory", () => {
	const options: ProductFactoryOptions = { idOf: (sequence: number): string => `id-${String(sequence)}`, skuPrefix: "T", skuPadWidth: 3, categoryIds: ["c1", "c2"] };

	it("fills every column with a plausible value", () => {
		for (const product of new ProductFactory(faker("p"), NOW, options).buildMany(30)) {
			expect(product.sku).toMatch(/^T-\d{3}$/u);
			expect(product.slug.endsWith(product.sku.toLowerCase())).toBe(true);
			expect(PRODUCT_ADJECTIVES.some((word) => product.name.startsWith(word))).toBe(true);
			expect(PRODUCT_NOUNS.some((word) => product.name.endsWith(word))).toBe(true);
			expect(product.price).toMatch(/^\d+\.\d{2}$/u);
			expect(product.compareAtPrice === null || Number(product.compareAtPrice) > Number(product.price)).toBe(true);
			expect(options.categoryIds).toContain(product.categoryId);
			expect(product.brand.length).toBeGreaterThan(0);
			expect(product.shortDescription.length).toBeGreaterThan(0);
			expect(product.description.length).toBeGreaterThan(0);
			expect(Number(product.updatedAt)).toBe(NOW);
			expect(Number(product.createdAt)).toBeGreaterThanOrEqual(NOW - 365 * DAY_MS);
		}
	});

	it("gives the same catalogue for the same seed, another for another seed", () => {
		const names = (seed: string): string[] => new ProductFactory(faker(seed), NOW, options).buildMany(10).map((product) => product.name + product.price);
		expect(names("a")).toStrictEqual(names("a"));
		expect(names("a")).not.toStrictEqual(names("b"));
	});
});

describe("CategoryFactory", () => {
	it("walks the departments, then numbers collections, with slugs and generated descriptions", () => {
		const rows = new CategoryFactory(faker("c"), NOW, (sequence: number): string => `cat-${String(sequence)}`).buildMany(DEPARTMENT_NAMES.length + 1);
		expect(rows.slice(0, 1).map((row) => [row.name, row.slug, row.sortOrder])).toStrictEqual([["Electronics", "electronics", 1]]);
		expect(rows.slice(-1).map((row) => [row.name, row.slug])).toStrictEqual([["Electronics — Collection 2", "electronics-collection-2"]]);
		for (const row of rows) {
			expect(row.description.length).toBeGreaterThan(0);
			expect(Number(row.updatedAt)).toBe(NOW);
		}
	});

	it("gives the demo categories their stable ids", () => {
		expect(categorySeedIds(2)).toStrictEqual([buildCategorySeedId(1), buildCategorySeedId(2)]);
		expect(buildCategorySeedRows(NOW).map((row) => row.id)).toStrictEqual(categorySeedIds());
		expect(categorySeedIds()).toHaveLength(CATEGORY_SEED_COUNT);
	});
});

describe("demo products", () => {
	it("keeps their stable ids and SKUs", () => {
		const rows = buildProductSeedRows(NOW);
		expect(rows).toHaveLength(PRODUCT_SEED_COUNT);
		expect(rows.slice(0, 1).map((row) => [row.id, row.sku])).toStrictEqual([[buildProductSeedId(1), "SKU-0001"]]);
	});
});
