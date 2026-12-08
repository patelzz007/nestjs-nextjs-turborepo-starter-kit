// Every CI job ends by recording its diagnostics when it failed or was cancelled (.github/actions/ci-diagnostics),
// so a job the kernel killed for memory, or one cut off at its time limit, leaves its evidence behind. A new job
// without the step fails here; so does one whose artifact name would clash with another job's.

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { workflow } from "../../testing/manifests.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../..");
const WORKFLOW = workflow(readFileSync(path.join(REPO_ROOT, ".github/workflows/ci.yml"), "utf8"));

const DIAGNOSTICS_ACTION = "./.github/actions/ci-diagnostics";
/** Runs after a failed step, and when the run was cancelled or the job hit its time limit; never on success. */
const ON_FAILURE_OR_CANCEL = "failure() || cancelled()";
/** A matrix value in an expression, e.g. `${{ matrix.shard }}`: what tells one matrix entry's artifact from another's. */
const MATRIX_VALUE = /\$\{\{ matrix\.[a-z]+ \}\}/u;

const jobs = Object.entries(WORKFLOW.jobs).map(([id, job]) => ({ id, job, last: job.steps?.at(-1) }));

describe("CI diagnostics on every job", () => {
	it.each(jobs.map(({ id }) => id))("%s ends by recording its diagnostics when it failed or was cancelled", (id) => {
		const last = jobs.find((entry) => entry.id === id)?.last;

		expect(last?.uses).toBe(DIAGNOSTICS_ACTION);
		expect(last?.if).toBe(ON_FAILURE_OR_CANCEL);
	});

	it("gives each job's artifact its own name, a matrix job's per entry", () => {
		const names = jobs.map(({ id, job, last }) => {
			const name = String(last?.with?.name);
			expect(name.startsWith(id)).toBe(true);
			expect(MATRIX_VALUE.test(name)).toBe(job.strategy?.matrix !== undefined);
			return name;
		});

		expect(new Set(names).size).toBe(names.length);
	});

	it("is the action's only use: no job records diagnostics anywhere but at its end", () => {
		const uses = jobs.flatMap(({ job }) => (job.steps ?? []).filter((step) => step.uses === DIAGNOSTICS_ACTION));

		expect(uses).toHaveLength(jobs.length);
	});
});
