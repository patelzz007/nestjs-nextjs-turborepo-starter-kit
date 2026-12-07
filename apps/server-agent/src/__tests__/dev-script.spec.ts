import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";

/** The part of package.json this spec reads. */
const PackageScriptsSchema = z.object({ scripts: z.object({ dev: z.string() }) });

/**
 * `pnpm dev` runs no `^build` first (root turbo.json), so the dev agent must read `@workspace/shared` from its
 * TypeScript source: Node's `development` export condition points it at `src/`. Without the flag Node loads
 * its `dist/`, which `dev` no longer builds.
 */
describe("the server agent's dev script", () => {
	it("runs tsx watch with the development export condition, so it needs no package build", () => {
		const packageJson = path.resolve(import.meta.dirname, "..", "..", "package.json");
		const { scripts } = PackageScriptsSchema.parse(JSON.parse(readFileSync(packageJson, "utf8")));

		expect(scripts.dev).toContain("tsx watch --conditions=development src/main.ts");
	});
});
