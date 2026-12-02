import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";

const load = (): Promise<object> => import("../cli.ts");

describe("wait-for-http cli", () => {
	const fetch = vi.fn<typeof globalThis.fetch>();

	beforeEach(() => {
		fetch.mockReset();
		vi.stubGlobal("fetch", fetch);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("says every URL is ready once each answers", async () => {
		fetch.mockResolvedValue(new Response(null, { status: 200 }));

		const run = await runCli(load, ["--timeout-ms", "1000", "http://localhost:8080/health", "http://localhost:3000/"]);

		expect(run).toMatchObject({ stdout: "Ready: http://localhost:8080/health, http://localhost:3000/\n", exitCode: undefined });
		expect(fetch).toHaveBeenCalledWith("http://localhost:8080/health", expect.objectContaining({ redirect: "manual" }));
	});

	it("lists what each URL last answered when the deadline passes", async () => {
		fetch.mockResolvedValue(new Response(null, { status: 503 }));
		vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(10_000);

		const run = await runCli(load, ["--timeout-ms", "5", "http://localhost:8080/health"]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toBe("Not ready after 5 ms:\n  - http://localhost:8080/health: HTTP 503\n");
		vi.restoreAllMocks();
	});

	it.each([
		[["--timeout-ms", "0", "http://localhost"], "--timeout-ms must be a positive integer"],
		[["--timeout-ms", "5"], "pass at least one URL"],
		[["not a url"], "Invalid URL"],
	])("refuses the arguments %j", async (argv, message) => {
		const run = await runCli(load, argv);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain(`wait-for-http failed: ${message}`);
	});

	it("waits for every URL, the first included, when no timeout is given", async () => {
		fetch.mockResolvedValue(new Response(null, { status: 204 }));

		const run = await runCli(load, ["http://localhost:8080/", "http://localhost:3000/"]);

		expect(run).toMatchObject({ exitCode: undefined, stdout: "Ready: http://localhost:8080/, http://localhost:3000/\n" });
	});
});
