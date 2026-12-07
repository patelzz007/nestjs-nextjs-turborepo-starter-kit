import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import { nextSteps, PACKAGE_NAME, scaffoldFiles, versionsInUse, type ManifestDependencies } from "./scaffold-package.ts";

/** The exit codes. */
export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;

/** The usage line, printed with any argument error. */
export const USAGE = "Usage: pnpm tools scaffold-package <name> [--nestjs] [--contracts]   (name: lower-case words joined by hyphens)";

/** Where public packages live and what they are named. */
export interface ScaffoldPlace {
	readonly scope: string;
	readonly folder: string;
}

/** The parsed command line. */
export interface ScaffoldArguments {
	readonly name: string;
	readonly nestjs: boolean;
	readonly contracts: boolean;
}

const FLAGS = new Set(["--nestjs", "--contracts", "--"]);

/** The name and flags, or what is wrong with the command line. */
export function parseScaffoldArguments(argv: readonly string[]): ScaffoldArguments | { readonly error: string } {
	const names = argv.filter((argument) => !FLAGS.has(argument));
	const unknownFlag = names.find((argument) => argument.startsWith("--"));
	if (unknownFlag !== undefined) {
		return { error: `Unknown option ${unknownFlag}. ${USAGE}` };
	}
	const [name, ...extra] = names;
	if (name === undefined || extra.length > 0) {
		return { error: USAGE };
	}
	if (!PACKAGE_NAME.test(name)) {
		return { error: `"${name}" is not a package name. ${USAGE}` };
	}
	return { name, nestjs: argv.includes("--nestjs"), contracts: argv.includes("--contracts") };
}

const ManifestSchema = z.looseObject({
	name: z.string().optional(),
	dependencies: z.record(z.string(), z.string()).optional(),
	devDependencies: z.record(z.string(), z.string()).optional(),
});
type Manifest = z.output<typeof ManifestSchema>;

function readManifest(file: string): Manifest {
	return ManifestSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

/** The repository's root manifest and every package manifest under the packages folder, with their folders. */
function repositoryManifests(repoRoot: string, packagesDir: string): { readonly folder: string; readonly manifest: Manifest }[] {
	const packageFolders = readdirSync(packagesDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && existsSync(path.join(packagesDir, entry.name, "package.json")))
		.map((entry) => path.join(packagesDir, entry.name));
	return [repoRoot, ...packageFolders].map((folder) => ({ folder, manifest: readManifest(path.join(folder, "package.json")) }));
}

/** Writes a line to standard output. */
export function printLine(line: string): void {
	process.stdout.write(`${line}\n`);
}

/** Scaffolds a public package under `repoRoot`; returns the exit code. */
export function scaffoldPackageIn(repoRoot: string, place: ScaffoldPlace, argv: readonly string[], print: (line: string) => void = printLine): number {
	const parsed = parseScaffoldArguments(argv);
	if ("error" in parsed) {
		print(parsed.error);
		return EXIT_USAGE;
	}
	const packagesDir = path.join(repoRoot, place.folder);
	const target = path.join(packagesDir, parsed.name);
	const relativeTarget = path.posix.join(place.folder, parsed.name);
	if (existsSync(target)) {
		print(`${relativeTarget} already exists: nothing written.`);
		return EXIT_FAILED;
	}
	const manifests = repositoryManifests(repoRoot, packagesDir);
	const configPackage = manifests.find(({ manifest }) => manifest.name === `${place.scope}config`);
	if (configPackage === undefined) {
		print(`No ${place.scope}config package under ${place.folder}: it holds the licence and config every package uses.`);
		return EXIT_FAILED;
	}
	const versions = versionsInUse(manifests.map(({ manifest }): ManifestDependencies => manifest));
	if ("missing" in versions) {
		print(`No manifest in the repository declares ${versions.missing.join(", ")}: add it to a package first.`);
		return EXIT_FAILED;
	}
	const files = scaffoldFiles({
		name: parsed.name,
		scope: place.scope,
		nestjs: parsed.nestjs,
		contracts: parsed.contracts,
		licenseText: readFileSync(path.join(configPackage.folder, "LICENSE"), "utf8"),
		versions: versions.versions,
	});
	for (const file of files) {
		const destination = path.join(target, file.path);
		mkdirSync(path.dirname(destination), { recursive: true });
		writeFileSync(destination, file.content);
		print(`created ${relativeTarget}/${file.path}`);
	}
	print("");
	print("Next:");
	for (const [index, step] of nextSteps(`${place.scope}${parsed.name}`, relativeTarget).entries()) {
		print(`  ${String(index + 1)}. ${step}`);
	}
	return EXIT_OK;
}
