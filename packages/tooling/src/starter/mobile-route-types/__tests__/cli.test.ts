import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { settings } from "../../../shared/settings.ts";
import { runCli } from "../../../__tests__/cli-harness.ts";
import { ROUTE_TYPES_PATH } from "../mobile-route-types.ts";

const COMMITTED = path.join(path.resolve(import.meta.dirname, "../../../../../.."), settings.folders.mobile ?? "", ROUTE_TYPES_PATH);

const disk = vi.hoisted(() => ({ committed: "", writes: new Map<string, string>() }));
vi.mock("node:fs", () => ({
	readFileSync: (): string => disk.committed,
	writeFileSync: (file: string, content: string): void => {
		disk.writes.set(file, content);
	},
}));
vi.mock("../mobile-route-types.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../mobile-route-types.ts")>()),
	generateRouteTypes: (): Promise<string> => Promise.resolve("declare routes;\n"),
}));

const load = (): Promise<object> => import("../cli.ts");

describe("mobile-route-types cli", () => {
	beforeEach(() => {
		disk.writes.clear();
	});

	it("writes the generated route types over the committed copy", async () => {
		await runCli(load);

		expect(disk.writes.get(COMMITTED)).toBe("declare routes;\n");
	});

	it("passes the check when the committed copy is current, and fails it when it is not", async () => {
		disk.committed = "declare routes;\n";
		await expect(runCli(load, ["--check"])).resolves.toMatchObject({ exitCode: undefined, stderr: "" });

		disk.committed = "stale;\n";
		const stale = await runCli(load, ["--check"]);
		expect(stale.exitCode).toBe(1);
		expect(stale.stderr).toContain("is out of date with the screens");
		expect(disk.writes.size).toBe(0);
	});
});
