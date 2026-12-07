import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { publicPackageProblems } from "../../public-packages/public-packages.ts";
import { readPublicPackageFacts } from "../../public-packages/public-package-facts.ts";
import { EXIT_FAILED, EXIT_OK, EXIT_USAGE, parseScaffoldArguments, printLine, scaffoldPackageIn, USAGE } from "../run.ts";
import { nextSteps, scaffoldFiles, ScaffoldDependencySchema, versionsInUse, type ScaffoldOptions } from "../scaffold-package.ts";

const VERSIONS = {
	oxfmt: "0.81.0",
	oxlint: "1.96.0",
	"oxlint-tsgolint": "7.0.2009",
	"tsc-alias": "^1.9.12",
	tsrs: "7.1.0-beta.tsrs7",
	typescript: "7.0.2",
	vitest: "^5.1.2",
	zod: "4.6.7",
	"@nestjs/common": "^12.6.3",
	"@types/node": "^26.6.11",
};

const OPTIONS: ScaffoldOptions = { name: "cache", scope: "@kit/", nestjs: false, contracts: false, licenseText: "MIT License\n", versions: VERSIONS };

const ManifestSchema = z.looseObject({
	name: z.string(),
	private: z.boolean(),
	license: z.string(),
	exports: z.record(z.string(), z.json()),
	peerDependencies: z.record(z.string(), z.string()),
	devDependencies: z.record(z.string(), z.string()),
});

function fileOf(options: ScaffoldOptions, filePath: string): string {
	return scaffoldFiles(options).find((file) => file.path === filePath)?.content ?? "";
}

describe("scaffoldFiles", () => {
	it("writes a private MIT package with a development export, its config from the kit, and a first test", () => {
		expect(scaffoldFiles(OPTIONS).map((file) => file.path)).toStrictEqual([
			"package.json",
			"LICENSE",
			"README.md",
			"tsconfig.json",
			"tsconfig.build.json",
			"oxlint.config.ts",
			"vitest.config.ts",
			"src/index.ts",
			"src/__tests__/index.test.ts",
		]);
		const manifest = ManifestSchema.parse(JSON.parse(fileOf(OPTIONS, "package.json")));
		expect(manifest).toMatchObject({ name: "@kit/cache", private: true, license: "MIT", peerDependencies: { zod: "^4.6.7" } });
		expect(Object.keys(manifest.exports)).toStrictEqual(["."]);
		expect(manifest.exports["."]).toStrictEqual({
			development: { types: "./src/index.ts", default: "./src/index.ts" },
			types: "./dist/index.d.ts",
			default: "./dist/index.js",
		});
		expect(Object.keys(manifest.devDependencies)).toStrictEqual([
			"@kit/config",
			"@types/node",
			"oxfmt",
			"oxlint",
			"oxlint-tsgolint",
			"tsc-alias",
			"tsrs",
			"typescript",
			"vitest",
			"zod",
		]);
		expect(fileOf(OPTIONS, "LICENSE")).toBe("MIT License\n");
		expect(fileOf(OPTIONS, "tsconfig.json")).toContain('"extends": "@kit/config/tsconfig/base.json"');
		expect(fileOf(OPTIONS, "tsconfig.json")).toContain('"development"');
		// TypeScript 7 includes no @types on its own: without this, `Buffer` and `node:crypto` do not typecheck.
		expect(fileOf(OPTIONS, "tsconfig.json")).toContain('"types": [\n\t\t\t"node"\n\t\t]');
		expect(fileOf(OPTIONS, "tsconfig.build.json")).toContain('"outDir": "./dist"');
		expect(fileOf(OPTIONS, "oxlint.config.ts")).toContain('import { publicPackageConfig } from "@kit/config/oxlint/package";');
		expect(fileOf(OPTIONS, "oxlint.config.ts")).toContain("export default publicPackageConfig;");
		expect(fileOf(OPTIONS, "vitest.config.ts")).toContain("thresholds: { lines: 100, statements: 100, functions: 100, branches: 100 }");
		expect(fileOf(OPTIONS, "src/index.ts")).toContain('export const PACKAGE_NAME = "@kit/cache";');
		// The repository imports extensionless (no allowImportingTsExtensions): a `.ts` specifier fails the typecheck.
		expect(fileOf(OPTIONS, "src/__tests__/index.test.ts")).toContain('import { PACKAGE_NAME } from "../index";');
		expect(fileOf(OPTIONS, "README.md")).toContain("| **Runtime** | Node |");
		expect(fileOf(OPTIONS, "README.md")).toContain("Passed in by the caller, validated by zod (R7)");
		expect(fileOf(OPTIONS, "README.md")).not.toContain("/contracts");
	});

	it("adds the NestJS tsconfig, lint preset and peer dependency, and the contracts entry, when asked", () => {
		const options = { ...OPTIONS, nestjs: true, contracts: true };
		const manifest = ManifestSchema.parse(JSON.parse(fileOf(options, "package.json")));
		expect(manifest.peerDependencies).toStrictEqual({ zod: "^4.6.7", "@nestjs/common": "^12.6.3" });
		expect(manifest.devDependencies["@nestjs/common"]).toBe("^12.6.3");
		expect(Object.keys(manifest.exports)).toStrictEqual([".", "./contracts"]);
		expect(fileOf(options, "tsconfig.json")).toContain('"extends": "@kit/config/tsconfig/nestjs.json"');
		expect(fileOf(options, "oxlint.config.ts")).toContain('import { publicNestjsPackageConfig } from "@kit/config/oxlint/package";');
		expect(fileOf(options, "README.md")).toContain("| `@kit/cache/contracts` |");
		expect(fileOf(options, "README.md")).toContain("inside a NestJS application");
		expect(fileOf(options, "README.md")).toContain("`forRoot()` / `forRootAsync()`");
		expect(fileOf(options, "src/contracts/index.ts")).toContain("export const ExampleSchema");
		expect(fileOf(options, "src/contracts/__tests__/index.test.ts")).toContain("ExampleSchema.safeParse");
		expect(fileOf(options, "src/contracts/__tests__/index.test.ts")).toContain('import { ExampleSchema } from "../index";');
	});

	it("lists the next steps with the package's name and folder", () => {
		expect(nextSteps("@kit/cache", "packages/cache")).toStrictEqual([
			"pnpm install",
			"Replace every TODO in packages/cache/README.md and package.json",
			"pnpm --filter @kit/cache lint && pnpm --filter @kit/cache typecheck && pnpm --filter @kit/cache test",
			'pnpm changeset   (a minor bump: "Introduce @kit/cache")',
		]);
	});
});

describe("versionsInUse", () => {
	it("takes each version from the first manifest that declares it, never a workspace link", () => {
		const result = versionsInUse([{ devDependencies: { typescript: "workspace:*", oxfmt: "0.81.0" } }, { dependencies: { ...VERSIONS, oxfmt: "0.1.0" } }]);
		expect(result).toStrictEqual({ versions: { ...VERSIONS, oxfmt: "0.81.0" } });
	});

	it("names every dependency no manifest declares", () => {
		expect(versionsInUse([{ dependencies: { zod: "4.6.7" } }, {}])).toStrictEqual({ missing: ScaffoldDependencySchema.options.filter((name) => name !== "zod") });
	});
});

describe("parseScaffoldArguments", () => {
	it("reads the name and the flags, skipping pnpm's --", () => {
		expect(parseScaffoldArguments(["--", "payment-gateway", "--contracts"])).toStrictEqual({ name: "payment-gateway", nestjs: false, contracts: true });
		expect(parseScaffoldArguments(["cache", "--nestjs"])).toStrictEqual({ name: "cache", nestjs: true, contracts: false });
	});

	it("refuses a missing or second name, an unknown option and a bad name", () => {
		expect(parseScaffoldArguments([])).toStrictEqual({ error: USAGE });
		expect(parseScaffoldArguments(["a", "b"])).toStrictEqual({ error: USAGE });
		expect(parseScaffoldArguments(["cache", "--nest"])).toStrictEqual({ error: `Unknown option --nest. ${USAGE}` });
		expect(parseScaffoldArguments(["Cache"])).toStrictEqual({ error: `"Cache" is not a package name. ${USAGE}` });
	});
});

describe("scaffoldPackageIn", () => {
	const PLACE = { scope: "@kit/", folder: "packages" };

	function scratchRepo(withConfig = true): string {
		const root = mkdtempSync(path.join(tmpdir(), "scaffold-package-"));
		writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "root", devDependencies: { typescript: VERSIONS.typescript } }));
		mkdirSync(path.join(root, "packages", "messaging"), { recursive: true });
		writeFileSync(path.join(root, "packages", "messaging", "package.json"), JSON.stringify({ name: "@workspace/messaging", dependencies: VERSIONS }));
		mkdirSync(path.join(root, "packages", "notes"));
		if (withConfig) {
			mkdirSync(path.join(root, "packages", "config"));
			writeFileSync(path.join(root, "packages", "config", "package.json"), JSON.stringify({ name: "@kit/config" }));
			writeFileSync(path.join(root, "packages", "config", "LICENSE"), "MIT License\nCopyright (c) 2026 The kit authors\n");
		}
		return root;
	}

	it("writes the package, which then obeys every public package rule, and prints what it made and what is next", () => {
		const root = scratchRepo();
		const lines: string[] = [];

		expect(scaffoldPackageIn(root, PLACE, ["cache", "--nestjs", "--contracts"], (line) => lines.push(line))).toBe(EXIT_OK);

		expect(readdirSync(path.join(root, "packages", "cache")).toSorted()).toStrictEqual([
			"LICENSE",
			"README.md",
			"oxlint.config.ts",
			"package.json",
			"src",
			"tsconfig.build.json",
			"tsconfig.json",
			"vitest.config.ts",
		]);
		expect(readFileSync(path.join(root, "packages", "cache", "LICENSE"), "utf8")).toContain("The kit authors");
		expect(publicPackageProblems(readPublicPackageFacts(root, "packages/cache"), { publicScope: "@kit/", privateScope: "@workspace/" })).toStrictEqual([]);
		expect(lines).toContain("created packages/cache/package.json");
		expect(lines).toContain("  1. pnpm install");
	});

	it("refuses an existing folder, a repository without the config package, and missing versions", () => {
		const root = scratchRepo();
		const lines: string[] = [];
		expect(scaffoldPackageIn(root, PLACE, ["messaging"], (line) => lines.push(line))).toBe(EXIT_FAILED);
		expect(scaffoldPackageIn(scratchRepo(false), PLACE, ["cache"], (line) => lines.push(line))).toBe(EXIT_FAILED);
		writeFileSync(path.join(root, "packages", "messaging", "package.json"), JSON.stringify({ name: "@workspace/messaging" }));
		expect(scaffoldPackageIn(root, PLACE, ["cache"], (line) => lines.push(line))).toBe(EXIT_FAILED);
		expect(lines).toStrictEqual([
			"packages/messaging already exists: nothing written.",
			"No @kit/config package under packages: it holds the licence and config every package uses.",
			"No manifest in the repository declares oxfmt, oxlint, oxlint-tsgolint, tsc-alias, tsrs, vitest, zod, @nestjs/common, @types/node: add it to a package first.",
		]);
	});

	it("prints the usage and exits 2 on bad arguments", () => {
		const lines: string[] = [];
		expect(scaffoldPackageIn("/nowhere", PLACE, [], (line) => lines.push(line))).toBe(EXIT_USAGE);
		expect(lines).toStrictEqual([USAGE]);
	});

	it("prints to standard output by default", () => {
		const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
		printLine("hello");
		expect(write).toHaveBeenCalledWith("hello\n");
		write.mockRestore();
	});
});
