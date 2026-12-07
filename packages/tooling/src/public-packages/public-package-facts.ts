import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import { specifiersIn } from "../rewrite-imports/rewrite-imports.ts";
import { filesUnder } from "../rewrite-imports/run.ts";
import type { PackageEdges, PublicPackageFacts } from "./public-packages.ts";

const DependencyMapSchema = z.record(z.string(), z.string()).optional();

/** The parts of a package's `package.json` the checks read. */
const ManifestSchema = z.looseObject({
	name: z.string(),
	private: z.boolean().optional(),
	license: z.string().optional(),
	dependencies: DependencyMapSchema,
	devDependencies: DependencyMapSchema,
	peerDependencies: DependencyMapSchema,
	optionalDependencies: DependencyMapSchema,
});

const TSCONFIG_FILE = /^tsconfig.*\.json$/u;
/** A tsconfig's `extends`: one string, or a list of them (tsconfig files may hold comments, so not parsed as JSON). */
const EXTENDS_ONE = /"extends"\s*:\s*"(?<base>[^"]+)"/gu;
const EXTENDS_LIST = /"extends"\s*:\s*\[(?<list>[^\]]*)\]/gu;
const QUOTED = /"(?<value>[^"]+)"/gu;
const JSON_EXTENSION = ".json";
const BaseGroupSchema = z.object({ base: z.string() });
const ListGroupSchema = z.object({ list: z.string() });
const ValueGroupSchema = z.object({ value: z.string() });

/**
 * A line that holds an import or export statement (or the `} from "x"` close of a multi-line one). Only these are
 * read: a lint test's snippets (`'import { x } from "@workspace/shared";'`) are strings, not imports. Dynamic
 * `import()` and `require()` are not read here, as `workspace/restricted-imports` does not check them either.
 */
const STATEMENT_LINE = /^\s*(?:(?:import|export)\b|\})/u;

/** The module specifiers of a file's import and export statements. */
export function statementSpecifiersIn(source: string): string[] {
	return source
		.split("\n")
		.filter((line) => STATEMENT_LINE.test(line))
		.flatMap((line) => specifiersIn(line));
}

/** The `extends` values of one tsconfig's text. */
export function tsconfigExtendsIn(text: string): string[] {
	const single = [...text.matchAll(EXTENDS_ONE)].map((match) => BaseGroupSchema.parse(match.groups).base);
	const listed = [...text.matchAll(EXTENDS_LIST)].flatMap((match) =>
		[...ListGroupSchema.parse(match.groups).list.matchAll(QUOTED)].map((value) => ValueGroupSchema.parse(value.groups).value),
	);
	return [...single, ...listed];
}

/** A package folder's `package.json`, parsed. */
function readManifest(packageDir: string): z.output<typeof ManifestSchema> {
	return ManifestSchema.parse(JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8")));
}

/** Reads one package folder (relative to `repoRoot`) into the facts the checks need. */
export function readPublicPackageFacts(repoRoot: string, folder: string): PublicPackageFacts {
	const packageDir = path.join(repoRoot, folder);
	const manifest = readManifest(packageDir);
	const tsconfigs = readdirSync(packageDir).filter((file) => TSCONFIG_FILE.test(file));
	const codeFiles = filesUnder(packageDir).filter((file) => !file.endsWith(JSON_EXTENSION));
	return {
		folder,
		name: manifest.name,
		isPrivate: manifest.private === true,
		license: manifest.license,
		hasLicenseFile: existsSync(path.join(packageDir, "LICENSE")),
		hasReadme: existsSync(path.join(packageDir, "README.md")),
		dependencies: [...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.optionalDependencies ?? {})],
		devDependencies: Object.keys(manifest.devDependencies ?? {}),
		peerDependencies: Object.keys(manifest.peerDependencies ?? {}),
		tsconfigExtends: tsconfigs.flatMap((file) => tsconfigExtendsIn(readFileSync(path.join(packageDir, file), "utf8"))),
		imports: codeFiles.flatMap((file) =>
			statementSpecifiersIn(readFileSync(file, "utf8")).map((specifier) => ({ file: path.relative(packageDir, file).split(path.sep).join("/"), specifier })),
		),
	};
}

/** The package folders directly under `parentFolder` whose name is in `publicScope`. */
export function publicPackageFolders(repoRoot: string, parentFolder: string, publicScope: string): string[] {
	return readdirSync(path.join(repoRoot, parentFolder), { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && existsSync(path.join(repoRoot, parentFolder, entry.name, "package.json")))
		.map((entry) => path.posix.join(parentFolder, entry.name))
		.filter((folder) => readManifest(path.join(repoRoot, folder)).name.startsWith(publicScope))
		.toSorted();
}

/** Each public package's dependencies on other public packages, for the cycle check. */
export function publicPackageEdges(packages: readonly PublicPackageFacts[], publicScope: string): PackageEdges[] {
	return packages.map((facts) => ({
		name: facts.name,
		dependsOn: [...facts.dependencies, ...facts.devDependencies, ...facts.peerDependencies].filter((name) => name.startsWith(publicScope)),
	}));
}
