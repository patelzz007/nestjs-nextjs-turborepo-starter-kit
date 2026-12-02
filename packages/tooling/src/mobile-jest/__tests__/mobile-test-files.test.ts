/**
 * Checks on the mobile app's Jest test files that need to read them, so they run here, in Node: the app's own tsconfig
 * has no Node types (its code runs on Hermes). expo-boilerplate keeps the same checks in its test/__tests__/.
 *
 * - The split tests (apps/mobile/test/shards.ts): a split long test has exactly one file per shard, each running its
 *   own shard. A missing file would silently drop every item of its shard.
 * - Query clients: every TanStack Query client a test constructs is handed to `trackQueryClient` (test/query-clients),
 *   which stops its cache timers after the test. On 2026-11-22 a bare one held a Jest worker open for its whole
 *   5-minute gcTime after the last test.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";

const MOBILE = path.resolve(import.meta.dirname, "../../../../../apps/mobile");
const SHOWCASE_TESTS = path.join(MOBILE, "src/features/showcase/__tests__");

/** A split: the helper that declares its shard count, the stem of its files, and the call each file makes. */
interface Split {
	readonly helper: string;
	readonly constant: string;
	readonly stem: string;
	readonly call: string;
}

const SPLITS: readonly Split[] = [
	{ helper: "test/showcase-sweep.tsx", constant: "SHOWCASE_SWEEP_SHARDS", stem: "showcase-examples", call: "describeShowcaseSweep" },
	{ helper: "test/trace-play-out.tsx", constant: "TRACE_PLAY_OUT_SHARDS", stem: "trace-examples-use", call: "describeTracePlayOut" },
];

const ShardCountSchema = z.coerce.number().int().positive();

/** The shard count a helper declares as `export const <constant> = <n>;`. */
function declaredShards(source: string, constant: string): number {
	const match = new RegExp(`export const ${constant} = (?<count>\\d+);`, "u").exec(source);
	return ShardCountSchema.parse(match?.groups?.count);
}

/** The shard files `<stem>-<n>.test.tsx` among `names`, in shard order. */
function shardFiles(names: readonly string[], stem: string): string[] {
	const pattern = new RegExp(`^${stem}-(?<shard>\\d+)\\.test\\.tsx$`, "u");
	return names.filter((name: string): boolean => pattern.test(name)).toSorted((left: string, right: string): number => left.localeCompare(right, "en", { numeric: true }));
}

/** Every test file under `dir`, recursively. */
function testFilesIn(dir: string): string[] {
	return readdirSync(dir, { recursive: true, encoding: "utf8" })
		.filter((name: string): boolean => /\.test\.tsx?$/u.test(name))
		.map((name: string): string => path.join(dir, name));
}

/** A client constructed in a test, and one constructed straight into `trackQueryClient(…)`. */
const CONSTRUCTED = /\bnew\s+QueryClient\(/gu;
const CONSTRUCTED_TRACKED = /\btrackQueryClient\(\s*new\s+QueryClient\(/gu;

/** How many clients `source` constructs without handing them to `trackQueryClient`. */
function untrackedClients(source: string): number {
	const constructed = source.match(CONSTRUCTED)?.length ?? 0;
	const tracked = source.match(CONSTRUCTED_TRACKED)?.length ?? 0;
	return constructed - tracked;
}

describe("declaredShards", () => {
	it("reads the count a helper exports", () => {
		expect(declaredShards("export const SWEEP_SHARDS = 4;", "SWEEP_SHARDS")).toBe(4);
	});

	it("refuses a helper that does not declare it, or declares none", () => {
		expect(() => declaredShards("const SWEEP_SHARDS = 4;", "SWEEP_SHARDS")).toThrow();
		expect(() => declaredShards("export const SWEEP_SHARDS = 0;", "SWEEP_SHARDS")).toThrow();
	});
});

describe("shardFiles", () => {
	it("keeps only the stem's shard files, in numeric order (10 after 9)", () => {
		const names = ["sweep-10.test.tsx", "sweep-2.test.tsx", "sweep-9.test.tsx", "sweep.test.tsx", "other-1.test.tsx", "sweep-1.test.ts"];

		expect(shardFiles(names, "sweep")).toEqual(["sweep-2.test.tsx", "sweep-9.test.tsx", "sweep-10.test.tsx"]);
	});
});

describe.each(SPLITS)("the split $stem", ({ helper, constant, stem, call }) => {
	it("has one test file per shard, each running its own shard", () => {
		const shards = declaredShards(readFileSync(path.join(MOBILE, helper), "utf8"), constant);
		const files = shardFiles(readdirSync(SHOWCASE_TESTS), stem);

		expect(files).toEqual(Array.from({ length: shards }, (_unused: undefined, shard: number): string => `${stem}-${String(shard + 1)}.test.tsx`));
		files.forEach((name: string, shard: number): void => {
			expect(readFileSync(path.join(SHOWCASE_TESTS, name), "utf8")).toContain(`${call}(${String(shard)});`);
		});
	});

	it("left no unsplit file behind", () => {
		expect(readdirSync(SHOWCASE_TESTS)).not.toContain(`${stem}.test.tsx`);
	});
});

describe("untrackedClients", () => {
	it("counts a bare client, and not one constructed into trackQueryClient", () => {
		const bare = ["const client = new", "QueryClient();"].join(" ");
		const tracked = ["return trackQueryClient(\n    new", "QueryClient({ defaultOptions: {} })\n  );"].join(" ");

		expect(untrackedClients(bare)).toBe(1);
		expect(untrackedClients(tracked)).toBe(0);
		expect(untrackedClients(`${bare}\n${tracked}`)).toBe(1);
		expect(untrackedClients("const client = createTestQueryClient();")).toBe(0);
	});
});

describe("the mobile tests", () => {
	it("hand every query client they construct to test/query-clients for disposal", () => {
		const files = [...testFilesIn(path.join(MOBILE, "src")), ...testFilesIn(path.join(MOBILE, "test"))];

		const leaking = files.filter((file: string): boolean => untrackedClients(readFileSync(file, "utf8")) > 0);

		expect(files.length).toBeGreaterThan(0);
		expect(leaking.map((file: string): string => path.relative(MOBILE, file))).toEqual([]);
	});
});
