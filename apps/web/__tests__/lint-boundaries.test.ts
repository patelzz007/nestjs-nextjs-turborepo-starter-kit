// ============================================
// lint-boundaries.test.ts - lint canary for the import/env boundaries
// ============================================
// Lints fixture snippets against this app's REAL composed oxlint config
// (oxlint.config.ts) and asserts the boundary rules fire. If a config change
// silently drops a boundary, this test fails (rules/13-ci-cd-and-quality-gates.md,
// "lint canary"). The snippets are linted in a temp directory at the same
// relative paths (@kit/config/oxlint/testing); only the boundary rules
// are compared, and type-aware rules are off, so the canary needs no program.

import { lintAsIf, type LintReport } from "@kit/config/oxlint/testing";
import { beforeAll, describe, expect, it } from "vitest";

import config from "../oxlint.config";

const BOUNDARY_RULES: ReadonlySet<string> = new Set(["workspace/restricted-imports", "no-restricted-properties", "workspace/no-server-import-in-client-component"]);

const RESTRICTED_IMPORTS: readonly (readonly [label: string, specifier: string])[] = [
	["another app", "@workspace/admin/lib/constants"],
	["the API app", "@workspace/api"],
	["a package's src internals", "@workspace/ui/src/lib/core/utils"],
	["a package's dist output", "@workspace/shared/dist/index.js"],
	["a deep @workspace/shared path", "@workspace/shared/runtime/index"],
	["a relative climb into packages/", "../../../packages/shared/src/index"],
	["Prisma", "@prisma/client"],
	["NestJS", "@nestjs/common"],
	["the Node-only messaging package", "@kit/messaging"],
	["the analytics inbox", "@workspace/analytics-inbox"],
	["a queue client", "bullmq"],
	["the Kafka client", "@platformatic/kafka"],
];

const SERVER_ONLY_MODULES: readonly string[] = [
	"@/lib/env/env.server",
	"server-only",
	"next/headers",
	"@/lib/auth/server",
	"@/lib/web-server-api",
	"@workspace/client/lib/api/server-api",
];

/**
 * Every import-boundary snippet, keyed by its own file under components/ (the same folder, so the same globs apply).
 * They — and the env-boundary snippets below — are linted in ONE oxlint run: a process per case made the canary slow
 * enough to time out under a parallel run (the env cases still ran one process each until 2026-12-04).
 */
const IMPORT_SNIPPETS: Readonly<Record<string, string>> = {
	"components/public-entry.tsx": [
		'import { PERMISSION } from "@workspace/shared";',
		'import { useAuth } from "@workspace/client/lib/contexts/identity";',
		"export const probe = [PERMISSION, useAuth];",
		"",
	].join("\n"),
	"components/server-component.tsx": 'import { serverEnv } from "@/lib/env/env.server";\nexport const probe = serverEnv;\n',
	"components/client-type-import.tsx": '"use client";\nimport type { WebServerCaller } from "@/lib/web-server-api";\nexport type Probe = WebServerCaller;\n',
	...Object.fromEntries(
		RESTRICTED_IMPORTS.map(([, specifier], index: number): [string, string] => [
			`components/restricted-${String(index)}.tsx`,
			`import * as forbidden from "${specifier}";\nexport const probe = forbidden;\n`,
		]),
	),
	...Object.fromEntries(
		SERVER_ONLY_MODULES.map((specifier: string, index: number): [string, string] => [
			`components/client-${String(index)}.tsx`,
			`"use client";\nimport * as serverThing from "${specifier}";\nexport const probe = serverThing;\n`,
		]),
	),
};

/** Reading `process.env` directly; the env boundary allows it only in the two env modules. */
const ENV_READ = "export const probe = process.env.NEXT_PUBLIC_API_URL;\n";

/** The env-boundary snippets, each at the path whose globs it tests (batched into the same run). */
const ENV_SNIPPETS: Readonly<Record<string, string>> = {
	"components/env-probe.tsx": ENV_READ,
	"lib/env/env.client.ts": ENV_READ,
	"lib/env/env.server.ts": ENV_READ,
	"instrumentation.ts": "export const probe = process.env.NEXT_RUNTIME;\n",
	"lib/env/env.schema.ts": "export const probe = process.env.NEXT_RUNTIME;\n",
};

let importReports: Readonly<Record<string, LintReport[]>> = {};

beforeAll((): void => {
	importReports = lintAsIf(config, { ...IMPORT_SNIPPETS, ...ENV_SNIPPETS });
});

/** The boundary rules the batched run reported for one snippet. */
function importViolations(relativePath: string): string[] {
	return (importReports[relativePath] ?? []).map((report: LintReport): string => report.ruleId).filter((ruleId: string): boolean => BOUNDARY_RULES.has(ruleId));
}

describe("import boundaries (apps/web effective lint config)", () => {
	it("lints every snippet", () => {
		expect(Object.keys(importReports).sort()).toEqual(Object.keys({ ...IMPORT_SNIPPETS, ...ENV_SNIPPETS }).sort());
	});

	it("allows imports through public package entry points", () => {
		expect(importViolations("components/public-entry.tsx")).toEqual([]);
	});

	it.each(RESTRICTED_IMPORTS.map(([label], index: number): [string, number] => [label, index]))("rejects importing %s", (_label: string, index: number) => {
		expect(importViolations(`components/restricted-${String(index)}.tsx`)).toContain("workspace/restricted-imports");
	});

	it.each(SERVER_ONLY_MODULES.map((specifier: string, index: number): [string, number] => [specifier, index]))(
		'rejects a value import of the server-only module "%s" from a "use client" file',
		(_specifier: string, index: number) => {
			expect(importViolations(`components/client-${String(index)}.tsx`)).toContain("workspace/no-server-import-in-client-component");
		},
	);

	it("allows the same server module in a Server Component", () => {
		expect(importViolations("components/server-component.tsx")).toEqual([]);
	});

	it("allows a type-only import of a server module from a client file (erased at build)", () => {
		expect(importViolations("components/client-type-import.tsx")).toEqual([]);
	});
});

describe("env boundary (apps/web effective lint config)", () => {
	it("rejects process.env outside the env modules", () => {
		expect(importViolations("components/env-probe.tsx")).toContain("no-restricted-properties");
	});

	it("allows process.env inside lib/env/env.client.ts and lib/env/env.server.ts", () => {
		expect(importViolations("lib/env/env.client.ts")).toEqual([]);
		expect(importViolations("lib/env/env.server.ts")).toEqual([]);
	});

	it("rejects process.env in instrumentation.ts and the pure schema module", () => {
		expect(importViolations("instrumentation.ts")).toContain("no-restricted-properties");
		expect(importViolations("lib/env/env.schema.ts")).toContain("no-restricted-properties");
	});
});
