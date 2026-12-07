import { describe, expect, it } from "vitest";

import {
	effectRestrictedSyntaxConfig,
	PUBLIC_PACKAGE_RESTRICTED_IMPORT_PATTERNS,
	publicEffectPackageConfig,
	publicNestjsPackageConfig,
	publicPackageConfig,
	publicPackageImportBoundaryConfig,
	requireDesignDocConfig,
} from "../oxlint/package.js";
import { composeConfigs } from "../oxlint/compose.js";
import { isolatedConfig, ruleIdsFor, ruleMessagesFor } from "../oxlint/testing.js";

const BOUNDARY_ONLY = isolatedConfig({ overrides: [publicPackageImportBoundaryConfig] });
const RULE = "workspace/restricted-imports";

describe("the public package boundary (packages plan R1, R2)", () => {
	it.each([
		["a private workspace package", 'import { apiContract } from "@workspace/shared";'],
		["a private workspace package's subpath", 'import { config } from "@workspace/oxlint-config/base";'],
		["a type-only import of a private workspace package", 'import type { Session } from "@workspace/shared";'],
		["an app, by relative path", 'import { bootstrap } from "../../../apps/api/src/main";'],
		["another package, by relative path", 'import { publish } from "../../../packages/messaging/src/index";'],
	])("refuses %s", (_what, code) => {
		expect(ruleIdsFor(BOUNDARY_ONLY, code, "src/cache.service.ts")).toEqual([RULE]);
	});

	it("names the rule it enforces in the message", () => {
		expect(ruleMessagesFor(BOUNDARY_ONLY, 'import { z } from "@workspace/shared";', "src/a.ts", RULE)).toEqual([expect.stringContaining("packages plan R1")]);
		expect(ruleMessagesFor(BOUNDARY_ONLY, 'import { b } from "../../apps/web/b";', "src/a.ts", RULE)).toEqual([expect.stringContaining("packages plan R2")]);
	});

	it.each([
		["another public package", 'import { composeConfigs } from "@kit/config/oxlint/compose";'],
		["an npm package", 'import { z } from "zod";'],
		["a Node built-in", 'import { createHash } from "node:crypto";'],
		["a file of its own", 'import { CacheKey } from "./cache-key";'],
		["a parent folder of its own", 'import { CacheKey } from "../domain/cache-key";'],
	])("allows %s", (_what, code) => {
		expect(ruleIdsFor(BOUNDARY_ONLY, code, "src/infrastructure/cache.service.ts")).toEqual([]);
	});

	it("applies to every kind of source file", () => {
		expect(publicPackageImportBoundaryConfig.files).toEqual(expect.arrayContaining(["**/*.ts", "**/*.tsx", "**/*.js", "**/*.mjs"]));
		expect(PUBLIC_PACKAGE_RESTRICTED_IMPORT_PATTERNS).toHaveLength(2);
	});
});

describe("the public package presets", () => {
	const PRIVATE_FIELD = "export class Verifier {\n\tpublic constructor(private readonly secret: string) {}\n\tpublic key(): string {\n\t\treturn this.secret;\n\t}\n}\n";
	const UNDERSCORED_FIELD = "export class Verifier {\n\tpublic constructor(private readonly _secret: string) {}\n\tpublic key(): string {\n\t\treturn this._secret;\n\t}\n}\n";

	it("require the repository's leading underscore on private members, NestJS packages included (owner, 2026-12-03)", () => {
		expect(ruleIdsFor(publicPackageConfig, PRIVATE_FIELD, "src/verifier.ts")).toContain("workspace/naming-convention");
		expect(ruleIdsFor(publicNestjsPackageConfig, PRIVATE_FIELD, "src/verifier.ts")).toContain("workspace/naming-convention");
		expect(ruleIdsFor(publicPackageConfig, UNDERSCORED_FIELD, "src/verifier.ts")).not.toContain("workspace/naming-convention");
		expect(ruleIdsFor(publicNestjsPackageConfig, UNDERSCORED_FIELD, "src/verifier.ts")).not.toContain("workspace/naming-convention");
	});

	it("both keep the public package boundary in force", () => {
		expect(ruleIdsFor(publicPackageConfig, 'import { x } from "@workspace/shared";\n', "src/a.ts")).toContain(RULE);
		expect(ruleIdsFor(publicNestjsPackageConfig, 'import { x } from "@workspace/shared";\n', "src/a.ts")).toContain(RULE);
	});
});

describe("the design-documentation override (decision E7)", () => {
	const UNDOCUMENTED = "export function run(): void {}\n";
	const DOCUMENTED = "/**\n * Runs.\n *\n * **How to use:** `run()`.\n * **Where to use:** anywhere.\n * **Design:** a plain function.\n */\nexport function run(): void {}\n";

	it.each([
		["the plain preset", publicPackageConfig],
		["the NestJS preset", publicNestjsPackageConfig],
		["the Effect preset", publicEffectPackageConfig],
	])("is in force in %s (D-01: every kit is documented)", (_preset, preset) => {
		expect(ruleIdsFor(preset, UNDOCUMENTED, "src/run.ts")).toContain("workspace/require-design-doc");
		expect(ruleIdsFor(preset, DOCUMENTED, "src/run.ts")).not.toContain("workspace/require-design-doc");
	});

	it("leaves tests to their describe and it names", () => {
		expect(ruleIdsFor(publicPackageConfig, UNDOCUMENTED, "src/__tests__/run.test.ts")).not.toContain("workspace/require-design-doc");
		expect(ruleIdsFor(publicPackageConfig, UNDOCUMENTED, "src/run.spec.ts")).not.toContain("workspace/require-design-doc");
	});

	it("is the one override the presets compose (composing it again changes nothing)", () => {
		const twice = composeConfigs(publicPackageConfig, { overrides: [requireDesignDocConfig] });
		expect(ruleIdsFor(twice, UNDOCUMENTED, "src/run.ts")).toEqual(ruleIdsFor(publicPackageConfig, UNDOCUMENTED, "src/run.ts"));
	});
});

describe("the Effect package preset (decision E2)", () => {
	const EFFECT_NEVER = "export type Fetch = Effect.Effect<string, never, HttpClient>;\n";
	const PLAIN_NEVER = "export function fail(value: never): void {}\n";

	it("allows `never` as a type argument of a qualified Effect type, which the plain preset refuses", () => {
		expect(ruleIdsFor(publicEffectPackageConfig, EFFECT_NEVER, "src/client.ts")).not.toContain("workspace/restricted-syntax");
		expect(ruleIdsFor(publicPackageConfig, EFFECT_NEVER, "src/client.ts")).toContain("workspace/restricted-syntax");
	});

	it("still refuses `never` anywhere else", () => {
		expect(ruleIdsFor(publicEffectPackageConfig, PLAIN_NEVER, "src/client.ts")).toContain("workspace/restricted-syntax");
	});

	it("keeps the naming convention and the public package boundary in force", () => {
		const PRIVATE_FIELD = "export class Client {\n\tpublic constructor(private readonly secret: string) {}\n\tpublic key(): string {\n\t\treturn this.secret;\n\t}\n}\n";
		expect(ruleIdsFor(publicEffectPackageConfig, PRIVATE_FIELD, "src/client.ts")).toContain("workspace/naming-convention");
		expect(ruleIdsFor(publicEffectPackageConfig, 'import { x } from "@workspace/shared";\n', "src/a.ts")).toContain(RULE);
	});

	it("applies the Effect variant to TypeScript files only", () => {
		expect(effectRestrictedSyntaxConfig.files).toEqual(["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"]);
	});
});
