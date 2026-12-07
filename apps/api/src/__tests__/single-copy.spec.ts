// ============================================
// single-copy.spec.ts - one NestJS and one Prisma client for the whole API (packages plan R9, task 0b-7)
// ============================================
// NestJS keys its dependency injection on class identity, and the Prisma client carries the one transaction the unit
// of work and RLS settings live in. A second copy of either (another version, or the same version installed twice
// because a package bundles it instead of peering it) breaks both without a compile error: a token from copy A is a
// different class from copy B's. So every place the API's code can be reached from (the API itself, and every
// dependency of the API that uses NestJS or Prisma) must resolve each of them to the SAME file.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";

const API_ROOT = resolve(import.meta.dirname, "../..");
const SINGLETONS = ["@nestjs/common", "@nestjs/core", "@prisma/client"];

const ManifestSchema = z.looseObject({
	dependencies: z.record(z.string(), z.string()).optional(),
	devDependencies: z.record(z.string(), z.string()).optional(),
	peerDependencies: z.record(z.string(), z.string()).optional(),
});

function manifestAt(directory: string): z.output<typeof ManifestSchema> {
	return ManifestSchema.parse(JSON.parse(readFileSync(resolve(directory, "package.json"), "utf8")));
}

/**
 * The real directory `name` resolves to from `fromDirectory`, found the way Node finds it: in the `node_modules` of
 * that directory and then of each parent (skipping a parent that is itself a `node_modules` folder). Not through
 * `require.resolve("<name>/package.json")`, which a package's `exports` map may not allow.
 */
function packageDirectory(name: string, fromDirectory: string): string {
	let directory = fromDirectory;
	while (directory !== dirname(directory)) {
		const candidate = join(directory, "node_modules", name);
		if (basename(directory) !== "node_modules" && existsSync(join(candidate, "package.json"))) {
			return realpathSync(candidate);
		}
		directory = dirname(directory);
	}
	throw new Error(`${name} is not installed where ${fromDirectory} can reach it`);
}

const apiManifest = manifestAt(API_ROOT);
const apiDependencies = Object.keys({ ...apiManifest.dependencies, ...apiManifest.devDependencies });

/** The API and each of its dependencies that itself uses NestJS or Prisma (as a dependency or a peer). */
const origins: readonly string[] = [
	API_ROOT,
	...apiDependencies
		.map((name: string): string => packageDirectory(name, API_ROOT))
		.filter((directory: string): boolean => {
			const manifest = manifestAt(directory);
			const used = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies });
			return SINGLETONS.some((singleton: string): boolean => used.includes(singleton));
		}),
];

describe("one copy of NestJS and Prisma (packages plan R9)", () => {
	it("finds the API's NestJS and Prisma users among its dependencies", () => {
		expect(origins.length).toBeGreaterThan(SINGLETONS.length);
	});

	it.each(SINGLETONS)("%s resolves to one directory from the API and from every dependency that uses it", (singleton: string) => {
		const directories = new Set(
			origins
				.filter(
					(origin: string): boolean => origin === API_ROOT || Object.keys({ ...manifestAt(origin).dependencies, ...manifestAt(origin).peerDependencies }).includes(singleton),
				)
				.map((origin: string): string => packageDirectory(singleton, origin)),
		);

		expect([...directories]).toHaveLength(1);
	});
});
