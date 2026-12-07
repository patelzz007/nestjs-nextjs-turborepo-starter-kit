import { describe, expect, it } from "vitest";

import { k6Script, ZOD_MODULE_URL } from "../k6-script";

describe("k6Script", () => {
	it("reads its plan from LOAD_TEST_CONFIG and tags requests with their step and traffic key", () => {
		const script: string = k6Script();

		expect(script).toContain("__ENV.LOAD_TEST_CONFIG");
		expect(script).toContain("X-Load-Test-Key");
		expect(script).toContain("step");
		expect(script).toContain("export default function");
	});

	it("keeps each virtual user's session cookies across iterations (it signs in once, then reuses the session)", () => {
		expect(k6Script()).toContain("noCookiesReset: true");
	});

	it("imports zod from the runner's own copy, or from the URL it is given (A-02)", () => {
		expect(ZOD_MODULE_URL).toMatch(/^file:\/\/.+\/zod\/.+\.js$/u);
		expect(k6Script().split("\n").slice(0, 1)).toStrictEqual([`import { z } from ${JSON.stringify(ZOD_MODULE_URL)};`]);
		expect(k6Script("file:///zod.js").split("\n").slice(0, 1)).toStrictEqual(['import { z } from "file:///zod.js";']);
	});

	it("validates answers with zod schemas, never with typeof or Array.isArray (the repository's rule holds in k6 too)", () => {
		const script = k6Script();
		expect(script).toContain("IdListSchema.safeParse(body)");
		expect(script).not.toMatch(/\btypeof\b|Array\.isArray/u);
	});
});
