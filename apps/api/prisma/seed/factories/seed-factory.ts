// ============================================
// prisma/seed/factories/seed-factory.ts - the base every seed factory extends (plan item P-05)
// ============================================
// A factory turns "the n-th row of this kind" into a complete row: every column filled (seed-every-column rule),
// content from `@faker-js/faker`, ids from `uuid.uuidFor` (stable across reseeds of the same seed). Factories are pure:
// no Prisma, no clock reads beyond the `now` they are given, so they are unit-testable and the e2e helpers can build
// rows with the same rules (P-08).

import type { Faker } from "@faker-js/faker";

/**
 * The contract and the shared loop of every seed factory.
 *
 * **How to use:** `class ProductFactory extends SeedFactory<ProductSeedRow> { protected buildOne(sequence) {…} }`,
 * then `new ProductFactory(sectionFaker("products"), now).buildMany(count)`.
 * **Where to use:** seed modules and e2e fixtures that need realistic rows of one aggregate; never in product code.
 * **Design:** Template Method — `buildMany` fixes the loop and the 1-based numbering, subclasses supply `buildOne`
 * (OCP: a new aggregate is a new subclass). Abstraction + encapsulation: callers see `build` / `buildMany` only; the
 * faker and the clock are injected (DIP), so a test can pass a fixed seed and time.
 */
export abstract class SeedFactory<Row> {
	/**
	 * @param faker the section's seeded faker (one per factory, so adding rows elsewhere never shifts this one's data)
	 * @param now the run's "now" in epoch milliseconds; every relative date is computed from it
	 */
	public constructor(
		protected readonly faker: Faker,
		protected readonly now: number,
	) {}

	/**
	 * The `sequence`-th row (1-based), complete.
	 *
	 * **How to use:** `factory.build(1)`.
	 * **Where to use:** a single fixture row.
	 * **Design:** delegates to the subclass's `buildOne` (Template Method hook).
	 *
	 * @throws RangeError when `sequence` is not a positive whole number.
	 */
	public build(sequence: number): Row {
		if (!Number.isSafeInteger(sequence) || sequence < 1) {
			throw new RangeError(`A seed row's sequence must be a whole number from 1, got ${String(sequence)}`);
		}
		return this.buildOne(sequence);
	}

	/**
	 * Rows 1 … `count`, in order.
	 *
	 * **How to use:** `factory.buildMany(volume.products)`.
	 * **Where to use:** the seed module that writes this aggregate.
	 * **Design:** the template's fixed part (the loop); the varying part is `buildOne`.
	 */
	public buildMany(count: number): Row[] {
		const rows: Row[] = [];
		for (let sequence = 1; sequence <= count; sequence += 1) {
			rows.push(this.build(sequence));
		}
		return rows;
	}

	/**
	 * Builds the `sequence`-th row; `sequence` is already checked.
	 *
	 * **Design:** the Template Method hook each aggregate implements (polymorphism).
	 */
	protected abstract buildOne(sequence: number): Row;
}
