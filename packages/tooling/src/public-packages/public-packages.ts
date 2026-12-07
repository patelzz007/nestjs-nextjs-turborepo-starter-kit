// The rules every public package obeys, checked from what is on disk (packages plan §3: R1, R2, R9, R13, R14).
//
// A public package leaves this repository at the split (phase 7) and is installed by products that never saw it, so
// it must not lean on anything private here. Lint catches an import in source (`@kit/config/oxlint/package`); this
// checks what lint cannot see: the manifest, the config files lint ignores, relative paths that leave the package
// folder without naming `apps/` or `packages/`, and cycles between the packages.

import path from "node:path";

/** What the checks need to know about one public package. */
export interface PublicPackageFacts {
	/** The package folder, relative to the repository root (`packages/cache`). */
	readonly folder: string;
	readonly name: string;
	readonly isPrivate: boolean;
	readonly license: string | undefined;
	readonly hasLicenseFile: boolean;
	readonly hasReadme: boolean;
	readonly dependencies: readonly string[];
	readonly devDependencies: readonly string[];
	readonly peerDependencies: readonly string[];
	/** Every `extends` of every tsconfig in the package. */
	readonly tsconfigExtends: readonly string[];
	/** Every module specifier in the package's code and config files, with the file (relative to the package folder). */
	readonly imports: readonly { readonly file: string; readonly specifier: string }[];
}

/** The repository's names: the public scope, and the private scope a public package may never depend on. */
export interface PublicPackageScopes {
	readonly publicScope: string;
	readonly privateScope: string;
}

/** The licence every public package carries (owner's decision P2). */
export const PUBLIC_PACKAGE_LICENSE = "MIT";

/** Packages one copy of which the application must own: a public package peers them (R9), never bundles them. */
const SINGLE_COPY_DEPENDENCY = /^(?:@nestjs\/|@prisma\/|prisma$|zod$|pg$)/u;

/** True when a relative specifier from `file` (inside the package) points outside the package folder. */
function leavesPackage(file: string, specifier: string): boolean {
	const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
	return target === ".." || target.startsWith("../");
}

/** Every rule the package breaks, as one line each (empty when it obeys them all). */
export function publicPackageProblems(facts: PublicPackageFacts, scopes: PublicPackageScopes): string[] {
	const problems: string[] = [];
	const where = `${facts.name} (${facts.folder})`;
	if (!facts.name.startsWith(scopes.publicScope)) {
		problems.push(`${where}: a public package is named under ${scopes.publicScope}`);
	}
	if (!facts.isPrivate) {
		problems.push(`${where}: stays "private": true until the first publish (decision P4)`);
	}
	if (facts.license !== PUBLIC_PACKAGE_LICENSE || !facts.hasLicenseFile) {
		problems.push(`${where}: needs "license": "${PUBLIC_PACKAGE_LICENSE}" and a LICENSE file (decision P2)`);
	}
	if (!facts.hasReadme) {
		problems.push(`${where}: needs a README in the rules/14 shape (R13)`);
	}
	for (const dependency of [...facts.dependencies, ...facts.devDependencies, ...facts.peerDependencies]) {
		if (dependency.startsWith(scopes.privateScope)) {
			problems.push(`${where}: depends on the private ${dependency} (R1, R14)`);
		}
	}
	for (const dependency of facts.dependencies) {
		if (SINGLE_COPY_DEPENDENCY.test(dependency)) {
			problems.push(`${where}: ${dependency} must be a peer dependency, so the application keeps one copy (R9)`);
		}
	}
	for (const base of facts.tsconfigExtends) {
		if (!base.startsWith(scopes.publicScope) && !base.startsWith("./")) {
			problems.push(`${where}: a tsconfig extends ${base}; a public package's config comes from ${scopes.publicScope} packages only (R14)`);
		}
	}
	for (const { file, specifier } of facts.imports) {
		if (specifier.startsWith(scopes.privateScope)) {
			problems.push(`${where}: ${file} imports the private ${specifier} (R1, R14)`);
		} else if (specifier.startsWith(".") && leavesPackage(file, specifier)) {
			problems.push(`${where}: ${file} imports ${specifier}, outside the package folder (R2)`);
		}
	}
	return problems;
}

/** One public package's name and the public packages it depends on (any kind of dependency). */
export interface PackageEdges {
	readonly name: string;
	readonly dependsOn: readonly string[];
}

/** Every dependency cycle between the packages, each as the names around the loop (first name repeated at the end). */
export function dependencyCycles(packages: readonly PackageEdges[]): string[][] {
	const edges = new Map(packages.map((entry) => [entry.name, entry.dependsOn.filter((name) => name !== entry.name)]));
	const cycles: string[][] = [];
	const seen = new Set<string>();
	const visit = (name: string, trail: readonly string[]): void => {
		const loopStart = trail.indexOf(name);
		if (loopStart !== -1) {
			const loop = [...trail.slice(loopStart), name];
			const key = loop.slice(0, -1).toSorted().join(">");
			if (!seen.has(key)) {
				seen.add(key);
				cycles.push(loop);
			}
			return;
		}
		for (const next of edges.get(name) ?? []) {
			visit(next, [...trail, name]);
		}
	};
	for (const name of edges.keys()) {
		visit(name, []);
	}
	return cycles;
}
