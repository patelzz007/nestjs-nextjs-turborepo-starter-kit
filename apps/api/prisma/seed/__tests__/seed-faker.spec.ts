import { describe, expect, it } from "vitest";

import { InvalidRandomSeedError, MAX_RANDOM_SEED, seedFaker } from "../seed-faker";
import { SEED_LOCALE } from "../seed-locale";

describe("seedFaker", () => {
	it("is fully determined by (seed, label): same pair, same data", () => {
		const draw = (seed: number, label: string): readonly string[] => {
			const faker = seedFaker(seed, label);
			return [faker.person.fullName(), faker.location.street(), faker.phone.number({ style: "international" })];
		};
		expect(draw(7, "members")).toEqual(draw(7, "members"));
		expect(draw(7, "members")).not.toEqual(draw(8, "members"));
		expect(draw(7, "members")).not.toEqual(draw(7, "locations"));
	});

	it("writes Malaysian data in English (en_MY)", () => {
		const faker = seedFaker(1, "locale");
		expect(SEED_LOCALE.metadata?.code).toBe("en_MY");
		expect(faker.phone.number({ style: "international" })).toMatch(/^\+60\d{8,10}$/u);
		expect(faker.location.country()).toBe("Malaysia");
		expect(faker.location.street()).toMatch(/^(Jalan|Persiaran) /u);
		expect(faker.company.name()).toMatch(/Sdn\. Bhd\.|Berhad|Enterprise|Holdings/u);
	});

	it("falls back to faker's English data for what en_MY leaves out", () => {
		expect(seedFaker(1, "fallback").lorem.sentence().length).toBeGreaterThan(0);
	});

	it.each([-1, 1.5, MAX_RANDOM_SEED + 1])("refuses the seed %s", (seed: number) => {
		expect(() => seedFaker(seed, "x")).toThrow(InvalidRandomSeedError);
	});

	it("accepts both ends of the range", () => {
		expect(seedFaker(0, "x").person.fullName()).toBe(seedFaker(0, "x").person.fullName());
		expect(seedFaker(MAX_RANDOM_SEED, "x").person.fullName()).toBe(seedFaker(MAX_RANDOM_SEED, "x").person.fullName());
	});

	it("names the bad seed in the error", () => {
		expect(new InvalidRandomSeedError(-1)).toMatchObject({ name: "InvalidRandomSeedError", seed: -1 });
	});
});
