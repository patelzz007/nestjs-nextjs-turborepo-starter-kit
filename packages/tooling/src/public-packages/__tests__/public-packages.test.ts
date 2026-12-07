import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { publicPackageEdges, publicPackageFolders, readPublicPackageFacts, tsconfigExtendsIn } from "../public-package-facts.ts";
import { dependencyCycles, publicPackageProblems, type PublicPackageFacts } from "../public-packages.ts";

const SCOPES = { publicScope: "@kit/", privateScope: "@workspace/" };

const HEALTHY: PublicPackageFacts = {
	folder: "packages/cache",
	name: "@kit/cache",
	isPrivate: true,
	license: "MIT",
	hasLicenseFile: true,
	hasReadme: true,
	dependencies: ["ioredis"],
	devDependencies: ["@kit/config", "vitest"],
	peerDependencies: ["@nestjs/common", "zod"],
	tsconfigExtends: ["@kit/config/tsconfig/nestjs.json", "./tsconfig.json"],
	imports: [
		{ file: "src/cache.service.ts", specifier: "./cache-key" },
		{ file: "src/nest/cache.module.ts", specifier: "../cache.service" },
		{ file: "oxlint.config.ts", specifier: "@kit/config/oxlint/base" },
	],
};

describe("publicPackageProblems", () => {
	it("finds nothing wrong with a package that obeys every rule", () => {
		expect(publicPackageProblems(HEALTHY, SCOPES)).toStrictEqual([]);
	});

	it("names each broken rule", () => {
		const broken: PublicPackageFacts = {
			...HEALTHY,
			name: "cache",
			isPrivate: false,
			license: "ISC",
			hasReadme: false,
			dependencies: ["@workspace/shared", "zod", "@nestjs/core", "@prisma/client", "pg", "prisma"],
			devDependencies: ["@workspace/oxlint-config"],
			peerDependencies: ["@workspace/messaging"],
			tsconfigExtends: ["@workspace/typescript-config/nextjs.json"],
			imports: [
				{ file: "src/a.ts", specifier: "@workspace/shared/schemas" },
				{ file: "src/a.ts", specifier: "../../messaging/src/index" },
				{ file: "src/a.ts", specifier: "../.." },
				{ file: "src/a.ts", specifier: ".." },
				{ file: "vitest.config.ts", specifier: "../oxlint-config/vitest" },
			],
		};

		expect(publicPackageProblems(broken, SCOPES)).toStrictEqual([
			"cache (packages/cache): a public package is named under @kit/",
			'cache (packages/cache): stays "private": true until the first publish (decision P4)',
			'cache (packages/cache): needs "license": "MIT" and a LICENSE file (decision P2)',
			"cache (packages/cache): needs a README in the rules/14 shape (R13)",
			"cache (packages/cache): depends on the private @workspace/shared (R1, R14)",
			"cache (packages/cache): depends on the private @workspace/oxlint-config (R1, R14)",
			"cache (packages/cache): depends on the private @workspace/messaging (R1, R14)",
			"cache (packages/cache): zod must be a peer dependency, so the application keeps one copy (R9)",
			"cache (packages/cache): @nestjs/core must be a peer dependency, so the application keeps one copy (R9)",
			"cache (packages/cache): @prisma/client must be a peer dependency, so the application keeps one copy (R9)",
			"cache (packages/cache): pg must be a peer dependency, so the application keeps one copy (R9)",
			"cache (packages/cache): prisma must be a peer dependency, so the application keeps one copy (R9)",
			"cache (packages/cache): a tsconfig extends @workspace/typescript-config/nextjs.json; a public package's config comes from @kit/ packages only (R14)",
			"cache (packages/cache): src/a.ts imports the private @workspace/shared/schemas (R1, R14)",
			"cache (packages/cache): src/a.ts imports ../../messaging/src/index, outside the package folder (R2)",
			"cache (packages/cache): src/a.ts imports ../.., outside the package folder (R2)",
			"cache (packages/cache): vitest.config.ts imports ../oxlint-config/vitest, outside the package folder (R2)",
		]);
	});

	it("needs the LICENSE file even when the manifest says MIT", () => {
		expect(publicPackageProblems({ ...HEALTHY, hasLicenseFile: false }, SCOPES)).toStrictEqual([
			'@kit/cache (packages/cache): needs "license": "MIT" and a LICENSE file (decision P2)',
		]);
	});
});

describe("dependencyCycles", () => {
	it("finds each loop once, whatever package it is entered from, and ignores a self-reference", () => {
		const cycles = dependencyCycles([
			{ name: "@kit/a", dependsOn: ["@kit/b", "@kit/a"] },
			{ name: "@kit/b", dependsOn: ["@kit/c"] },
			{ name: "@kit/c", dependsOn: ["@kit/a"] },
			{ name: "@kit/d", dependsOn: ["@kit/a", "@kit/unknown"] },
		]);
		expect(cycles).toStrictEqual([["@kit/a", "@kit/b", "@kit/c", "@kit/a"]]);
	});

	it("finds none in a tree", () => {
		expect(
			dependencyCycles([
				{ name: "@kit/a", dependsOn: ["@kit/b"] },
				{ name: "@kit/b", dependsOn: [] },
			]),
		).toStrictEqual([]);
	});
});

describe("reading a package folder", () => {
	function scratchRepo(): string {
		const root = mkdtempSync(path.join(tmpdir(), "public-packages-"));
		const cache = path.join(root, "packages", "cache");
		mkdirSync(path.join(cache, "src"), { recursive: true });
		mkdirSync(path.join(cache, "node_modules", "dep"), { recursive: true });
		writeFileSync(
			path.join(cache, "package.json"),
			JSON.stringify({
				name: "@kit/cache",
				private: true,
				license: "MIT",
				dependencies: { ioredis: "1" },
				optionalDependencies: { "fsevents-like": "1" },
				devDependencies: { "@kit/config": "workspace:*" },
				peerDependencies: { zod: "4" },
			}),
		);
		writeFileSync(path.join(cache, "LICENSE"), "MIT");
		writeFileSync(path.join(cache, "tsconfig.json"), '{\n\t// a comment\n\t"extends": "@kit/config/tsconfig/nestjs.json"\n}\n');
		writeFileSync(path.join(cache, "tsconfig.build.json"), '{ "extends": ["./tsconfig.json", "@kit/config/tsconfig/base.json"] }');
		writeFileSync(
			path.join(cache, "src", "index.ts"),
			'export { CacheKey } from "./cache-key";\nimport { z } from "zod";\nconst snippet = \'import { x } from "@workspace/shared";\';\nimport {\n\tA,\n} from "./multi-line";\n',
		);
		writeFileSync(path.join(cache, "oxlint.config.ts"), 'import { config } from "@kit/config/oxlint/base";\n');
		writeFileSync(path.join(cache, "node_modules", "dep", "index.js"), 'require("@workspace/shared");\n');
		mkdirSync(path.join(root, "packages", "private-one"));
		writeFileSync(path.join(root, "packages", "private-one", "package.json"), JSON.stringify({ name: "@workspace/private-one" }));
		mkdirSync(path.join(root, "packages", "not-a-package"));
		writeFileSync(path.join(root, "packages", "loose-file.txt"), "x");
		return root;
	}

	it("reads the manifest, the licence and readme, every tsconfig extends and every import outside node_modules", () => {
		const root = scratchRepo();
		const facts = readPublicPackageFacts(root, "packages/cache");

		expect(facts).toStrictEqual({
			folder: "packages/cache",
			name: "@kit/cache",
			isPrivate: true,
			license: "MIT",
			hasLicenseFile: true,
			hasReadme: false,
			dependencies: ["ioredis", "fsevents-like"],
			devDependencies: ["@kit/config"],
			peerDependencies: ["zod"],
			tsconfigExtends: ["./tsconfig.json", "@kit/config/tsconfig/base.json", "@kit/config/tsconfig/nestjs.json"],
			imports: [
				{ file: "oxlint.config.ts", specifier: "@kit/config/oxlint/base" },
				{ file: "src/index.ts", specifier: "./cache-key" },
				{ file: "src/index.ts", specifier: "zod" },
				{ file: "src/index.ts", specifier: "./multi-line" },
			],
		});
	});

	it("lists only the public packages, and their edges to each other", () => {
		const root = scratchRepo();
		expect(publicPackageFolders(root, "packages", "@kit/")).toStrictEqual(["packages/cache"]);
		expect(publicPackageEdges([readPublicPackageFacts(root, "packages/cache")], "@kit/")).toStrictEqual([{ name: "@kit/cache", dependsOn: ["@kit/config"] }]);
	});

	it("reads a manifest with no dependencies and a package that is not private", () => {
		const root = mkdtempSync(path.join(tmpdir(), "public-packages-bare-"));
		mkdirSync(path.join(root, "bare"));
		writeFileSync(path.join(root, "bare", "package.json"), JSON.stringify({ name: "@kit/bare" }));
		expect(readPublicPackageFacts(root, "bare")).toMatchObject({
			isPrivate: false,
			license: undefined,
			dependencies: [],
			devDependencies: [],
			peerDependencies: [],
			imports: [],
		});
	});

	it("reads both forms of extends", () => {
		expect(tsconfigExtendsIn('{ "extends": "a" }')).toStrictEqual(["a"]);
		expect(tsconfigExtendsIn('{ "extends": ["b", "c"] }')).toStrictEqual(["b", "c"]);
		expect(tsconfigExtendsIn("{}")).toStrictEqual([]);
	});
});
