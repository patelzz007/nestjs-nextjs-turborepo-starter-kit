// Enhancement 3.6: CI runs the unit tests in shards, one runner each (.github/workflows/ci.yml → unit-test's
// matrix). A shard names its workspaces with turbo `--filter`s, so a workspace missing from every shard would
// silently never be tested in CI, and one in two shards would run twice. This reads the workspaces from disk:
// a new workspace with a `test` script fails here until it is given a shard.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { workflow } from "../../testing/manifests.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../..");
const WORKFLOW = workflow(readFileSync(path.join(REPO_ROOT, ".github/workflows/ci.yml"), "utf8"));

const ManifestSchema = z.object({ name: z.string(), scripts: z.record(z.string(), z.string()).optional() });
const ShardsSchema = z.array(z.object({ shard: z.string().min(1), filters: z.string().min(1) }).strict()).min(1);

/** Every workspace (apps/*, packages/*) whose package.json has a `test` script. */
function testedWorkspaces(): string[] {
	return ["apps", "packages", "infra"].flatMap((folder) =>
		readdirSync(path.join(REPO_ROOT, folder), { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && existsSync(path.join(REPO_ROOT, folder, entry.name, "package.json")))
			.map((entry) => path.join(REPO_ROOT, folder, entry.name, "package.json"))
			.filter((manifestPath) => existsSync(manifestPath))
			.map((manifestPath) => ManifestSchema.parse(JSON.parse(readFileSync(manifestPath, "utf8"))))
			.filter((manifest) => manifest.scripts?.test !== undefined)
			.map((manifest) => manifest.name),
	);
}

const shards = ShardsSchema.parse(WORKFLOW.jobs["unit-test"]?.strategy?.matrix?.include);

/** The admin suite runs split over runners of its own (unit-test-admin), its parts merged by unit-test-admin-coverage. */
const ADMIN_WORKSPACE = "@workspace/admin";
const adminParts = WORKFLOW.jobs["unit-test-admin"];
const adminCoverage = WORKFLOW.jobs["unit-test-admin-coverage"];
/** Where every part leaves its blob report, and where the merge reads them from (Vitest's default for both). */
const ADMIN_REPORTS = "apps/admin/.vitest/blob/";
/** A part's command: `test:part <this part>/<how many parts>`. */
const ADMIN_PART_RUN = /^pnpm --filter @workspace\/admin test:part \$\{\{ matrix\.part \}\}\/(?<count>\d+)$/u;
/** A private workspace (`@workspace/…`) or a public kit package (`@kit/…`), each named exactly. */
const FILTER_PATTERN = /^--filter=(?<name>@(?:workspace|kit)\/[a-z0-9-]+)$/u;

/** Each shard's workspaces, from its `--filter=` list (anything else in it is refused). */
const shardWorkspaces = shards.map(({ shard, filters }) => ({
	shard,
	workspaces: filters.split(" ").map((filter) => {
		const name = FILTER_PATTERN.exec(filter)?.groups?.name;
		if (name === undefined) {
			throw new Error(`Shard ${shard}: "${filter}" is not a --filter=@workspace/<name> or --filter=@kit/<name>`);
		}
		return name;
	}),
}));

describe("CI unit-test shards", () => {
	it("give every workspace with a test script exactly one shard (admin: its own split job)", () => {
		const assigned = [...shardWorkspaces.flatMap(({ workspaces }) => workspaces), ADMIN_WORKSPACE];
		expect([...assigned].sort()).toStrictEqual([...testedWorkspaces()].sort());
	});

	it("have unique names", () => {
		const names = shards.map(({ shard }) => shard);
		expect(new Set(names).size).toBe(names.length);
	});

	it("include the docs shard the documentation-only rule keeps running", () => {
		expect(shardWorkspaces.find(({ shard }) => shard === "docs")?.workspaces).toContain("@workspace/docs");
		expect(JSON.stringify(WORKFLOW.jobs["unit-test"]?.steps)).toContain("matrix.shard == 'docs'");
	});

	it("run each shard one workspace at a time, as the whole suite runs locally", () => {
		const run = WORKFLOW.jobs["unit-test"]?.steps?.find((step) => step.name === "Unit tests")?.run;
		expect(run).toBe("pnpm turbo run test --concurrency=1 ${{ matrix.filters }}");
	});
});

describe("CI admin suite, split over runners", () => {
	it("runs every part from 1 to the count its command splits by, so no test file is left out", () => {
		const run = adminParts?.steps?.find((step) => step.name === "Unit tests (part)")?.run ?? "";
		const count = Number(ADMIN_PART_RUN.exec(run)?.groups?.count);

		expect(count).toBeGreaterThan(1);
		expect(adminParts?.strategy?.matrix?.part).toStrictEqual(Array.from({ length: count }, (_: undefined, index: number) => index + 1));
	});

	it("keeps every part's report, and merges them only once every part has run", () => {
		const upload = adminParts?.steps?.find((step) => step.uses?.startsWith("actions/upload-artifact@") === true);
		const download = adminCoverage?.steps?.find((step) => step.uses?.startsWith("actions/download-artifact@") === true);

		expect(upload?.with?.path).toBe(ADMIN_REPORTS);
		expect(upload?.with?.["if-no-files-found"]).toBe("error");
		expect(download?.with?.path).toBe(ADMIN_REPORTS);
		expect(download?.with?.["merge-multiple"]).toBe(true);
		expect(adminCoverage?.needs).toContain("unit-test-admin");
	});

	it("applies the coverage floor to the merged suite, not to a part", () => {
		const runs = (adminCoverage?.steps ?? []).flatMap((step) => step.run ?? []);

		expect(runs).toContain("pnpm --filter @workspace/admin test:merge");
	});
});
