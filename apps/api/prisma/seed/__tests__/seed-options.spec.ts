import { describe, expect, it } from "vitest";

import { MAX_RANDOM_SEED } from "../seed-faker";
import { DEFAULT_SEED_SCENARIO, drawRandomSeed, FAKER_SEED_ENV, formatSeedUsage, parseSeedArguments, SeedArgumentError, SeedScenarioSchema } from "../seed-options";

/** A fixed draw, so the "no seed given" path is checked without randomness. */
const DRAWN_SEED = 31_337;
const fixedDraw = (): number => DRAWN_SEED;
/** Enough draws that two equal in a row would mean the source is not random (chance ≈ 2⁻³²). */
const DRAW_SAMPLES = 8;

describe("parseSeedArguments", () => {
	it("defaults to the development scenario and a drawn seed", () => {
		expect(parseSeedArguments([], {}, fixedDraw)).toEqual({ kind: "run", scenario: DEFAULT_SEED_SCENARIO, seed: DRAWN_SEED, allowDestructive: false });
		expect(DEFAULT_SEED_SCENARIO).toBe("development");
	});

	it("does not draw when --seed names the seed", () => {
		const neverDraw = (): number => {
			throw new Error("drew a seed although --seed was given");
		};
		expect(parseSeedArguments(["--seed", "5"], {}, neverDraw)).toMatchObject({ seed: 5 });
	});

	it.each(["empty", "development", "enterprise"])("accepts --scenario %s", (scenario) => {
		expect(parseSeedArguments(["--scenario", scenario])).toMatchObject({ kind: "run", scenario });
	});

	it("parses space-separated and inline (=) values", () => {
		expect(parseSeedArguments(["--scenario", "enterprise", "--seed", "123"])).toEqual({ kind: "run", scenario: "enterprise", seed: 123, allowDestructive: false });
		expect(parseSeedArguments(["--scenario=enterprise", "--seed=123"])).toEqual({ kind: "run", scenario: "enterprise", seed: 123, allowDestructive: false });
	});

	it("ignores the bare -- separator that pnpm forwards", () => {
		expect(parseSeedArguments(["--", "--scenario", "empty", "--seed", "7"])).toEqual({ kind: "run", scenario: "empty", seed: 7, allowDestructive: false });
	});

	it("parses the --allow-destructive opt-in (a flag without a value)", () => {
		expect(parseSeedArguments(["--allow-destructive", "--scenario", "empty"])).toMatchObject({ scenario: "empty", allowDestructive: true });
		expect(() => parseSeedArguments(["--allow-destructive", "--allow-destructive"])).toThrow(SeedArgumentError);
	});

	it("accepts the seed boundaries 0 and MAX_RANDOM_SEED", () => {
		expect(parseSeedArguments(["--seed", "0"])).toMatchObject({ seed: 0 });
		expect(parseSeedArguments(["--seed", String(MAX_RANDOM_SEED)])).toMatchObject({ seed: MAX_RANDOM_SEED });
	});

	it.each([{ argv: ["--help"] }, { argv: ["-h"] }, { argv: ["--scenario", "empty", "--help"] }])("returns the help command for $argv", ({ argv }) => {
		expect(parseSeedArguments(argv)).toEqual({ kind: "help" });
	});

	describe("rejects invalid input with SeedArgumentError", () => {
		it.each([
			[["--scenario", "production"], "Invalid option"],
			[["--seed", "abc"], "non-negative integer"],
			[["--seed=-1"], "non-negative integer"],
			[["--seed", "1.5"], "non-negative integer"],
			[["--seed", String(MAX_RANDOM_SEED + 1)], "at most"],
			[["--scenario"], "requires a value"],
			[["--scenario", "--seed", "1"], "requires a value"],
			[["--scenario="], "requires a value"],
			[["--scenario", "empty", "--scenario", "enterprise"], "more than once"],
			[["--scenrio", "empty"], "Unknown argument"],
			[["enterprise"], "Unknown argument"],
		])("%j", (argv, message) => {
			expect(() => parseSeedArguments(argv)).toThrow(SeedArgumentError);
			expect(() => parseSeedArguments(argv)).toThrow(message);
		});
	});
});

describe("FAKER_SEED (P-10: replay a printed seed)", () => {
	it("uses FAKER_SEED when --seed is absent", () => {
		expect(parseSeedArguments([], { [FAKER_SEED_ENV]: "42" })).toMatchObject({ kind: "run", seed: 42 });
	});

	it("lets --seed win over FAKER_SEED", () => {
		expect(parseSeedArguments(["--seed", "7"], { [FAKER_SEED_ENV]: "42" })).toMatchObject({ seed: 7 });
	});

	it("ignores an empty FAKER_SEED and draws a seed instead", () => {
		expect(parseSeedArguments([], { [FAKER_SEED_ENV]: "" }, fixedDraw)).toMatchObject({ seed: DRAWN_SEED });
		expect(parseSeedArguments([], {}, fixedDraw)).toMatchObject({ seed: DRAWN_SEED });
	});

	it("rejects an invalid FAKER_SEED, naming the variable", () => {
		expect(() => parseSeedArguments([], { [FAKER_SEED_ENV]: "abc" })).toThrow(SeedArgumentError);
		expect(() => parseSeedArguments([], { [FAKER_SEED_ENV]: "abc" })).toThrow(/FAKER_SEED/u);
	});

	it("still answers --help whatever FAKER_SEED holds", () => {
		expect(parseSeedArguments(["--help"], { [FAKER_SEED_ENV]: "abc" })).toEqual({ kind: "help" });
	});
});

describe("drawRandomSeed (P-10: every reseed gets fresh data)", () => {
	it("draws valid seeds that differ between runs", () => {
		const draws = Array.from({ length: DRAW_SAMPLES }, drawRandomSeed);
		for (const seed of draws) {
			expect(Number.isInteger(seed)).toBe(true);
			expect(seed).toBeGreaterThanOrEqual(0);
			expect(seed).toBeLessThanOrEqual(MAX_RANDOM_SEED);
		}
		expect(new Set(draws).size).toBeGreaterThan(1);
	});

	it("is the parser's default draw: runs without a seed differ", () => {
		const seeds = new Set(Array.from({ length: DRAW_SAMPLES }, () => parseSeedArguments([])).map((command) => (command.kind === "run" ? command.seed : -1)));
		expect(seeds.has(-1)).toBe(false);
		expect(seeds.size).toBeGreaterThan(1);
	});
});

describe("formatSeedUsage", () => {
	it("documents every scenario and both options", () => {
		const usage = formatSeedUsage();
		for (const scenario of SeedScenarioSchema.options) {
			expect(usage).toContain(scenario);
		}
		expect(usage).toContain("--scenario <name>");
		expect(usage).toContain("--seed <n>");
	});
});
