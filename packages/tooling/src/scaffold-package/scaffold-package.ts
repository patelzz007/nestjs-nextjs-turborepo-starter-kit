// `pnpm tools scaffold-package <name>`: the template every public kit package starts from (packages plan §3, task
// 0b-3). The files it writes obey R1–R14 on day one: MIT and private, config from `@kit/config` only, tests in
// `__tests__/` at 100% coverage, source exported under the `development` condition (as every workspace package
// here is), and an optional `./contracts` entry for platform-neutral zod schemas (R8).

import { z } from "zod";

/** What to scaffold. */
export interface ScaffoldOptions {
	/** The package's short name: lower-case words joined by hyphens (`cache`, `payment-gateway`). */
	readonly name: string;
	/** The public npm scope with its slash (`@kit/`). */
	readonly scope: string;
	/** NestJS code inside: the NestJS tsconfig (decorators) and lint preset, and NestJS as a peer dependency. */
	readonly nestjs: boolean;
	/** A `./contracts` entry: zod schemas only, importable by web and mobile (R8). */
	readonly contracts: boolean;
	/** The licence text, read from the shared config package so there is one copy of it. */
	readonly licenseText: string;
	/** The version this repository already uses of each dev dependency the template needs. */
	readonly versions: Readonly<Record<ScaffoldDependency, string>>;
}

/** The dependencies the template declares; their versions are read from the repository, never written here. */
export const ScaffoldDependencySchema = z.enum(["oxfmt", "oxlint", "oxlint-tsgolint", "tsc-alias", "tsrs", "typescript", "vitest", "zod", "@nestjs/common", "@types/node"]);
export type ScaffoldDependency = z.output<typeof ScaffoldDependencySchema>;
const VersionsSchema = z.record(ScaffoldDependencySchema, z.string().min(1));

/** A package name the template accepts. */
export const PACKAGE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

/** One file to write: its path inside the package folder and its text. */
export interface ScaffoldFile {
	readonly path: string;
	readonly content: string;
}

const JSON_INDENT = "\t";

function json(value: object): string {
	return `${JSON.stringify(value, null, JSON_INDENT)}\n`;
}

/** The `exports` entry for a source folder: TypeScript under `development`, the build otherwise. */
function exportEntry(sourceStem: string): object {
	return {
		development: { types: `./src/${sourceStem}.ts`, default: `./src/${sourceStem}.ts` },
		types: `./dist/${sourceStem}.d.ts`,
		default: `./dist/${sourceStem}.js`,
	};
}

function packageJson(options: ScaffoldOptions): string {
	const { versions } = options;
	const peerDependencies: Record<string, string> = { zod: `^${versions.zod}` };
	const devDependencies: Record<string, string> = {
		[`${options.scope}config`]: "workspace:*",
		// Kit packages run on Node: `Buffer`, `node:crypto` and the rest need Node's types in the package itself.
		"@types/node": versions["@types/node"],
		oxfmt: versions.oxfmt,
		oxlint: versions.oxlint,
		"oxlint-tsgolint": versions["oxlint-tsgolint"],
		"tsc-alias": versions["tsc-alias"],
		tsrs: versions.tsrs,
		typescript: versions.typescript,
		vitest: versions.vitest,
		zod: versions.zod,
	};
	if (options.nestjs) {
		peerDependencies["@nestjs/common"] = versions["@nestjs/common"];
		devDependencies["@nestjs/common"] = versions["@nestjs/common"];
	}
	return json({
		name: `${options.scope}${options.name}`,
		version: "0.0.0",
		description: "TODO: one sentence on what this package does.",
		type: "module",
		private: true,
		license: "MIT",
		scripts: {
			build: "tsrs -p tsconfig.build.json && tsc-alias -p tsconfig.build.json --resolve-full-paths",
			format: 'oxfmt "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"',
			lint: 'oxfmt --check "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}" && oxlint',
			typecheck: "tsrs --noEmit",
			test: "vitest run --coverage",
		},
		files: ["dist", "LICENSE", "README.md"],
		main: "./dist/index.js",
		types: "./dist/index.d.ts",
		exports: { ".": exportEntry("index"), ...(options.contracts ? { "./contracts": exportEntry("contracts/index") } : {}) },
		peerDependencies,
		devDependencies: Object.fromEntries(Object.entries(devDependencies).toSorted(([left], [right]) => left.localeCompare(right))),
	});
}

function tsconfig(options: ScaffoldOptions): string {
	return json({
		extends: `${options.scope}config/tsconfig/${options.nestjs ? "nestjs" : "base"}.json`,
		compilerOptions: {
			lib: ["es2022"],
			// TypeScript 7 includes no `@types/*` on its own: a Node package names Node's types.
			types: ["node"],
			stripInternal: true,
			noEmit: true,
			customConditions: ["development"],
		},
		include: ["src", "__tests__"],
		exclude: ["node_modules", "dist"],
	});
}

function tsconfigBuild(): string {
	return json({
		extends: "./tsconfig.json",
		compilerOptions: {
			noEmit: false,
			outDir: "./dist",
			rootDir: "./src",
			declaration: true,
			declarationMap: true,
			sourceMap: true,
			incremental: true,
			tsBuildInfoFile: "./dist/.tsbuildinfo",
		},
		include: ["src"],
		exclude: ["node_modules", "dist", "src/**/__tests__/**"],
	});
}

function oxlintConfig(options: ScaffoldOptions): string {
	const preset = options.nestjs ? "publicNestjsPackageConfig" : "publicPackageConfig";
	return [
		`import { ${preset} } from "${options.scope}config/oxlint/package";`,
		"",
		`/** ${options.scope}${options.name}: the public package preset (boundary R1, R2, R14 and the design-documentation rule, decision E7). */`,
		`export default ${preset};`,
		"",
	].join("\n");
}

function vitestConfig(): string {
	return [
		'import { defineConfig } from "vitest/config";',
		"",
		"// Tests live in `__tests__/` beside the code (R11). Every source file counts, loaded by a test or not.",
		"export default defineConfig({",
		"\ttest: {",
		"\t\tcoverage: {",
		'\t\t\tprovider: "v8",',
		'\t\t\treporter: ["text-summary"],',
		'\t\t\tinclude: ["src/**/*.ts"],',
		'\t\t\texclude: ["**/__tests__/**"],',
		"\t\t\tthresholds: { lines: 100, statements: 100, functions: 100, branches: 100 },",
		"\t\t},",
		"\t},",
		"});",
		"",
	].join("\n");
}

function readme(options: ScaffoldOptions): string {
	const fullName = `${options.scope}${options.name}`;
	const exportsRows = [
		`| \`${fullName}\` | TODO: the public API |`,
		...(options.contracts ? [`| \`${fullName}/contracts\` | Zod schemas and routes only, platform-neutral: web and mobile may import it (R8) |`] : []),
	];
	return [
		`# \`${fullName}\``,
		"",
		"TODO: what this package is, in one paragraph.",
		"",
		"| | |",
		"|---|---|",
		`| **Runtime** | ${options.nestjs ? "Node, inside a NestJS application" : "Node"} |`,
		'| **Licence** | MIT. `"private": true` until the first publish (decision P4) |',
		"| **Forbidden consumers** | TODO (for example: browser bundles, if it uses Node APIs) |",
		"",
		"## Public exports",
		"",
		"| Entry | What it gives |",
		"|---|---|",
		...exportsRows,
		"",
		"## Options",
		"",
		options.nestjs
			? "Through `forRoot()` / `forRootAsync()`, validated by zod at startup (R7). The package never reads `process.env`."
			: "Passed in by the caller, validated by zod (R7). The package never reads `process.env`.",
		"",
		"## Required models",
		"",
		"None. A package that owns tables ships them as `prisma/<package>.prisma`, merged by `db:schema` (R4), with its policies, permissions and seed builders (R5, R6, R10).",
		"",
		"## Tests",
		"",
		"Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Database and HTTP end-to-end tests stay in the application that uses the package.",
		"",
	].join("\n");
}

function indexSource(options: ScaffoldOptions): string {
	return [`/** The package's name, as published. */`, `export const PACKAGE_NAME = "${options.scope}${options.name}";`, ""].join("\n");
}

function indexTest(): string {
	return [
		'import { describe, expect, it } from "vitest";',
		"",
		'import { PACKAGE_NAME } from "../index";',
		"",
		'describe("the package", () => {',
		'\tit("names itself", () => {',
		"\t\texpect(PACKAGE_NAME.length).toBeGreaterThan(0);",
		"\t});",
		"});",
		"",
	].join("\n");
}

function contractsSource(): string {
	return [
		"// Zod schemas and routes only: no Node, NestJS or framework code, so web and mobile can import this entry (R8).",
		'import { z } from "zod";',
		"",
		"/** TODO: replace with the package's first contract. */",
		"export const ExampleSchema = z.object({ id: z.uuid() });",
		"",
	].join("\n");
}

function contractsTest(): string {
	return [
		'import { describe, expect, it } from "vitest";',
		"",
		'import { ExampleSchema } from "../index";',
		"",
		'describe("the contracts", () => {',
		'\tit("parse a valid value and refuse an invalid one", () => {',
		'\t\texpect(ExampleSchema.safeParse({ id: "019b76da-a810-7000-8000-000000000001" }).success).toBe(true);',
		'\t\texpect(ExampleSchema.safeParse({ id: "x" }).success).toBe(false);',
		"\t});",
		"});",
		"",
	].join("\n");
}

/** Every file of a new package, in the order they are written. */
export function scaffoldFiles(options: ScaffoldOptions): ScaffoldFile[] {
	return [
		{ path: "package.json", content: packageJson(options) },
		{ path: "LICENSE", content: options.licenseText },
		{ path: "README.md", content: readme(options) },
		{ path: "tsconfig.json", content: tsconfig(options) },
		{ path: "tsconfig.build.json", content: tsconfigBuild() },
		{ path: "oxlint.config.ts", content: oxlintConfig(options) },
		{ path: "vitest.config.ts", content: vitestConfig() },
		{ path: "src/index.ts", content: indexSource(options) },
		{ path: "src/__tests__/index.test.ts", content: indexTest() },
		...(options.contracts
			? [
					{ path: "src/contracts/index.ts", content: contractsSource() },
					{ path: "src/contracts/__tests__/index.test.ts", content: contractsTest() },
				]
			: []),
	];
}

/** The dependency maps of one `package.json`. */
export interface ManifestDependencies {
	readonly dependencies?: Readonly<Record<string, string>> | undefined;
	readonly devDependencies?: Readonly<Record<string, string>> | undefined;
}

/**
 * The version the repository's manifests declare for each template dependency (the first found; `deps:check` keeps
 * them equal), or the ones no manifest declares.
 */
export function versionsInUse(
	manifests: readonly ManifestDependencies[],
): { readonly versions: Readonly<Record<ScaffoldDependency, string>> } | { readonly missing: ScaffoldDependency[] } {
	const found = new Map<ScaffoldDependency, string>();
	for (const name of ScaffoldDependencySchema.options) {
		const version = manifests
			.flatMap((manifest) => [manifest.dependencies?.[name], manifest.devDependencies?.[name]])
			.find((candidate) => candidate !== undefined && !candidate.startsWith("workspace:"));
		if (version !== undefined) {
			found.set(name, version);
		}
	}
	const missing = ScaffoldDependencySchema.options.filter((name) => !found.has(name));
	return missing.length > 0 ? { missing } : { versions: VersionsSchema.parse(Object.fromEntries(found)) };
}

/** What to do after scaffolding. */
export function nextSteps(fullName: string, folder: string): string[] {
	return [
		"pnpm install",
		`Replace every TODO in ${folder}/README.md and package.json`,
		`pnpm --filter ${fullName} lint && pnpm --filter ${fullName} typecheck && pnpm --filter ${fullName} test`,
		`pnpm changeset   (a minor bump: "Introduce ${fullName}")`,
	];
}
