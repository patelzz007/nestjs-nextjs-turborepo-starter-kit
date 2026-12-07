import path from "node:path";

import { describe, expect, it } from "vitest";

import { settings } from "../../shared/settings.ts";
import { publicPackageEdges, publicPackageFolders, readPublicPackageFacts } from "../../public-packages/public-package-facts.ts";
import { dependencyCycles, publicPackageProblems } from "../../public-packages/public-packages.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../..");
const { scope, privateScope, folder } = settings.publicPackages;
const packages = publicPackageFolders(REPO_ROOT, folder, scope).map((packageFolder) => readPublicPackageFacts(REPO_ROOT, packageFolder));

describe("the public packages (packages plan R1, R2, R9, R13, R14)", () => {
	it("finds them, the shared config among them", () => {
		expect(packages.map((facts) => facts.name)).toContain(`${scope}config`);
	});

	it("each obeys every rule a manifest, config file or relative path can break", () => {
		expect(packages.flatMap((facts) => publicPackageProblems(facts, { publicScope: scope, privateScope }))).toStrictEqual([]);
	});

	it("depend on each other without a cycle", () => {
		expect(dependencyCycles(publicPackageEdges(packages, scope))).toStrictEqual([]);
	});
});
