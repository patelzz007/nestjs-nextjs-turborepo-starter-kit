import { randomInt } from "node:crypto";

import { PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";
import { z } from "zod";

import { MAX_RANDOM_SEED } from "./seed-faker";

// ---------------------------------------------------------------------------
// `pnpm db:seed` command-line contract.
//
//   pnpm db:seed                                        → development (default)
//   pnpm db:seed -- --scenario empty
//   pnpm db:seed -- --scenario minimal
//   pnpm db:seed -- --scenario enterprise --seed 123
//   pnpm db:seed -- --help
//
// argv is untrusted input, so it is tokenised here and validated with zod
// before any database work starts.
// ---------------------------------------------------------------------------

export const SeedScenarioSchema = z.enum(["empty", "minimal", "development", "enterprise"]);
export type SeedScenario = z.infer<typeof SeedScenarioSchema>;

export const DEFAULT_SEED_SCENARIO: SeedScenario = "development";

/**
 * The seed the generators start from until a run sets its own (`useSeedRandom`), and the fixed value specs replay.
 * A real run never uses it implicitly any more: without `--seed` / `FAKER_SEED` it draws one (plan item P-10).
 */
export const DEFAULT_RANDOM_SEED = 1;

/**
 * Where a run's seed comes from when neither `--seed` nor `FAKER_SEED` names one.
 *
 * **Design:** Strategy (DIP) — the CLI injects {@link drawRandomSeed}; specs inject a fixed draw, so parsing stays pure.
 */
export type SeedDraw = () => number;

/**
 * Draws a fresh seed in `0…MAX_RANDOM_SEED` from the OS CSPRNG (plan item P-10, owner decision D9 / Q-7).
 *
 * **What it does:** returns a uniformly random integer the faker PRNG accepts, so every reseed writes new generated
 * data; the seed CLI prints it, so the run can be replayed with `--seed N` or `FAKER_SEED=N`.
 * **How to use:** `parseSeedArguments(argv, env, drawRandomSeed)` — the default third argument already is this.
 * **Where to use:** the seed CLI only; never inside a seed module (they read the run's seed through `useSeedRandom`).
 * **Design:** SRP — one job (draw a seed); it is the production {@link SeedDraw} strategy.
 */
export function drawRandomSeed(): number {
	return randomInt(MAX_RANDOM_SEED + 1);
}

/** Human-readable summary of each scenario — rendered by `--help` and the docs. */
export const SEED_SCENARIO_DESCRIPTIONS: Readonly<Record<SeedScenario, string>> = {
	empty: "Reference data only: permissions, roles, role grants, capability catalog, ABAC demo condition. No users or tenants.",
	minimal: `Reference data + ONE verified super admin (${PLATFORM_ACCOUNTS.superAdmin.email}), nothing else: what a new product starts from.`,
	development: "Reference data + the full demo dataset (test accounts, tenants, rewards, stores, products, geo). Default.",
	enterprise: "Reference data + test accounts + one large deterministic tenant (many locations/stores/members/products). Honors --seed.",
};

const SCENARIO_FLAG = "--scenario";
const SEED_FLAG = "--seed";
/** Opt-in to seed a database that is not a local development/test database (see seed-guard.ts). */
export const ALLOW_DESTRUCTIVE_FLAG = "--allow-destructive";
const HELP_FLAGS: ReadonlySet<string> = new Set<string>(["--help", "-h"]);
/** pnpm/turbo forward a literal `--` separator in some versions — it carries no meaning here. */
const ARGUMENT_SEPARATOR = "--";

const SeedValueSchema = z
	.string()
	.regex(/^\d+$/, `--seed must be a non-negative integer (0–${String(MAX_RANDOM_SEED)})`)
	.transform(Number)
	.pipe(
		z
			.number()
			.int()
			.min(0)
			.max(MAX_RANDOM_SEED, `--seed must be at most ${String(MAX_RANDOM_SEED)}`),
	);

const RawSeedArgumentsSchema = z
	.object({
		scenario: SeedScenarioSchema.default(DEFAULT_SEED_SCENARIO),
		seed: SeedValueSchema,
		allowDestructive: z.boolean().default(false),
	})
	.strict();

export type SeedRunOptions = z.output<typeof RawSeedArgumentsSchema>;

export type SeedCommand = { readonly kind: "help" } | ({ readonly kind: "run" } & SeedRunOptions);

export class SeedArgumentError extends Error {
	public constructor(message: string) {
		super(message);
		this.name = "SeedArgumentError";
	}
}

interface RawSeedArguments {
	scenario?: string;
	seed?: string;
	allowDestructive?: boolean;
}

type ValueFlagName = "scenario" | "seed";

function valueFlagName(flag: string): ValueFlagName | null {
	if (flag === SCENARIO_FLAG) return "scenario";
	if (flag === SEED_FLAG) return "seed";
	return null;
}

function splitInlineValue(token: string): { readonly flag: string; readonly inlineValue: string | undefined } {
	const equalsIndex = token.indexOf("=");
	if (equalsIndex === -1) {
		return { flag: token, inlineValue: undefined };
	}
	return { flag: token.slice(0, equalsIndex), inlineValue: token.slice(equalsIndex + 1) };
}

/** Tokenises argv into raw string values; flag *shape* errors are reported here, value errors by zod. */
function tokenize(argv: readonly string[]): RawSeedArguments | "help" {
	const raw: RawSeedArguments = {};
	let index = 0;

	while (index < argv.length) {
		const token = argv.at(index);
		index += 1;
		if (token === undefined || token === ARGUMENT_SEPARATOR) {
			continue;
		}
		if (HELP_FLAGS.has(token)) {
			return "help";
		}
		if (token === ALLOW_DESTRUCTIVE_FLAG) {
			if (raw.allowDestructive !== undefined) {
				throw new SeedArgumentError(`${ALLOW_DESTRUCTIVE_FLAG} was given more than once.`);
			}
			raw.allowDestructive = true;
			continue;
		}

		const { flag, inlineValue } = splitInlineValue(token);
		const name = valueFlagName(flag);
		if (name === null) {
			throw new SeedArgumentError(`Unknown argument "${token}". Run with --help for usage.`);
		}
		if (raw[name] !== undefined) {
			throw new SeedArgumentError(`${flag} was given more than once.`);
		}

		let value = inlineValue;
		if (value === undefined) {
			const next = argv.at(index);
			if (next === undefined || next.startsWith("-")) {
				throw new SeedArgumentError(`${flag} requires a value.`);
			}
			value = next;
			index += 1;
		}
		if (value.length === 0) {
			throw new SeedArgumentError(`${flag} requires a value.`);
		}
		raw[name] = value;
	}

	return raw;
}

/** The environment variable that replays a seed run when `--seed` is not given (plan item P-10). */
export const FAKER_SEED_ENV = "FAKER_SEED";

/** The part of the environment the seed CLI reads. */
export interface SeedEnvironment {
	readonly [FAKER_SEED_ENV]?: string | undefined;
}

/**
 * Parses `process.argv.slice(2)` for the seed CLI. Throws {@link SeedArgumentError} on invalid input.
 *
 * The PRNG seed comes from `--seed`, else from `FAKER_SEED`, else a fresh random draw (plan item P-10) — so every
 * reseed writes new generated data, and a run printed as "seed 42" is replayed with either
 * `pnpm db:seed -- --seed 42` or `FAKER_SEED=42 pnpm db:seed`.
 *
 * **How to use:** `parseSeedArguments(process.argv.slice(2), process.env)`; specs pass a fixed `draw`.
 * **Where to use:** `prisma/seed.ts` only.
 * **Design:** pure apart from the injected `draw` (Strategy/DIP: argv, env and the random source are passed in, so
 * the spec needs no process state); one zod schema validates the value whichever source it came from (DRY).
 */
export function parseSeedArguments(argv: readonly string[], env: SeedEnvironment = {}, draw: SeedDraw = drawRandomSeed): SeedCommand {
	const tokens = tokenize(argv);
	if (tokens === "help") {
		return { kind: "help" };
	}
	const fromEnv = env[FAKER_SEED_ENV];
	if (tokens.seed === undefined && fromEnv !== undefined && fromEnv.length > 0) {
		const envSeed = SeedValueSchema.safeParse(fromEnv);
		if (!envSeed.success) {
			throw new SeedArgumentError(`${FAKER_SEED_ENV}: ${z.prettifyError(envSeed.error)}`);
		}
		tokens.seed = fromEnv;
	}
	tokens.seed ??= String(draw());

	const parsed = RawSeedArgumentsSchema.safeParse(tokens);
	if (!parsed.success) {
		throw new SeedArgumentError(z.prettifyError(parsed.error));
	}
	return { kind: "run", ...parsed.data };
}

/** `--help` text. */
export function formatSeedUsage(): string {
	const nameWidth = Math.max(...SeedScenarioSchema.options.map((scenario) => scenario.length));
	const scenarioLines = SeedScenarioSchema.options.map((scenario) => `  ${scenario.padEnd(nameWidth)}  ${SEED_SCENARIO_DESCRIPTIONS[scenario]}`);
	return [
		"Usage: pnpm db:seed [-- --scenario <name>] [--seed <n>] [--allow-destructive]",
		"",
		"Options:",
		`  --scenario <name>  Dataset to seed (default: ${DEFAULT_SEED_SCENARIO})`,
		`  --seed <n>         PRNG seed for generated data, 0–${String(MAX_RANDOM_SEED)} (default: ${FAKER_SEED_ENV}, else random — printed for replay)`,
		`  ${ALLOW_DESTRUCTIVE_FLAG}  Seed a database that is not local development/test (rewrites the demo tenants' rows)`,
		"  -h, --help         Show this message",
		"",
		"Scenarios:",
		...scenarioLines,
	].join("\n");
}
