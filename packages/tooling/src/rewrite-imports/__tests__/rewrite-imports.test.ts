import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { parseRewrites, rewriteCode, rewriteFile, rewriteJson, rewriteSpecifier } from "../rewrite-imports.ts";
import { EXIT_OK, EXIT_USAGE, filesUnder, parseArguments, printLine, rewriteImportsIn, USAGE } from "../run.ts";

const rewrites = [
	{ from: "@workspace/oxlint-config", to: "@kit/oxlint-config" },
	{ from: "../../platform/infrastructure/cache", to: "@kit/cache" },
];

describe("rewriteSpecifier", () => {
	it("rewrites an exact name and a subpath, keeping the subpath's tail, and leaves everything else", () => {
		expect(rewriteSpecifier("@workspace/oxlint-config", rewrites)).toBe("@kit/oxlint-config");
		expect(rewriteSpecifier("@workspace/oxlint-config/base", rewrites)).toBe("@kit/oxlint-config/base");
		expect(rewriteSpecifier("@workspace/oxlint-config-extra", rewrites)).toBe("@workspace/oxlint-config-extra");
		expect(rewriteSpecifier("zod", rewrites)).toBe("zod");
	});
});

describe("rewriteCode", () => {
	it("rewrites every kind of module specifier and nothing else", () => {
		const source = [
			'import { config } from "@workspace/oxlint-config/base";',
			"import type { X } from '@workspace/oxlint-config';",
			'import "@workspace/oxlint-config/side-effect";',
			'export * from "../../platform/infrastructure/cache/index";',
			'const lazy = await import("@workspace/oxlint-config/next-js");',
			'const old = require("@workspace/oxlint-config");',
			'vi.mock("../../platform/infrastructure/cache");',
			'const text = "@workspace/oxlint-config is a name in a sentence";',
			'import { z } from "zod";',
		].join("\n");

		const result = rewriteCode(source, rewrites);

		expect(result.changes).toBe(7);
		expect(result.text).toBe(
			[
				'import { config } from "@kit/oxlint-config/base";',
				"import type { X } from '@kit/oxlint-config';",
				'import "@kit/oxlint-config/side-effect";',
				'export * from "@kit/cache/index";',
				'const lazy = await import("@kit/oxlint-config/next-js");',
				'const old = require("@kit/oxlint-config");',
				'vi.mock("@kit/cache");',
				'const text = "@workspace/oxlint-config is a name in a sentence";',
				'import { z } from "zod";',
			].join("\n"),
		);
	});

	it("returns the source unchanged when nothing matches", () => {
		expect(rewriteCode('import { z } from "zod";\n', rewrites)).toStrictEqual({ text: 'import { z } from "zod";\n', changes: 0 });
	});
});

describe("rewriteJson and rewriteFile", () => {
	it("renames a dependency and an extends, and only whole specifiers", () => {
		const manifest = '{ "devDependencies": { "@workspace/oxlint-config": "workspace:*" }, "extends": "@workspace/oxlint-config/base.json", "x": "@workspace/oxlint-configs" }';
		const result = rewriteJson(manifest, rewrites);
		expect(result.changes).toBe(2);
		expect(result.text).toBe('{ "devDependencies": { "@kit/oxlint-config": "workspace:*" }, "extends": "@kit/oxlint-config/base.json", "x": "@workspace/oxlint-configs" }');
	});

	it("picks the JSON rewriter for .json and the code rewriter otherwise", () => {
		expect(rewriteFile("package.json", '{"@workspace/oxlint-config": "1"}', rewrites).text).toBe('{"@kit/oxlint-config": "1"}');
		expect(rewriteFile("a.ts", 'import "@workspace/oxlint-config";', rewrites).text).toBe('import "@kit/oxlint-config";');
	});
});

describe("parseRewrites and parseArguments", () => {
	it("parses from=to pairs and refuses anything else", () => {
		expect(parseRewrites(["a=b"])).toStrictEqual({ rewrites: [{ from: "a", to: "b" }] });
		expect(parseRewrites(["a"])).toStrictEqual({ error: '--map needs from=to, got "a"' });
		expect(parseRewrites(["a=b", "a=b=c"])).toStrictEqual({ error: '--map needs from=to, got "a=b=c"' });
	});

	it("splits maps from targets, skips pnpm's --, and refuses a missing map value, a bad map or no target", () => {
		expect(parseArguments(["--", "--map", "a=b", "apps", "packages"])).toStrictEqual({ rewrites: [{ from: "a", to: "b" }], moves: [], targets: ["apps", "packages"] });
		expect(parseArguments(["--map"])).toStrictEqual({ error: "--map needs a value" });
		expect(parseArguments(["--map", "a=b"])).toStrictEqual({ error: USAGE });
		expect(parseArguments(["apps"])).toStrictEqual({ error: USAGE });
		expect(parseArguments(["--map", "nope", "apps"])).toStrictEqual({ error: '--map needs from=to, got "nope"' });
	});
});

describe("rewriteImportsIn", () => {
	function scratchRepo(): string {
		const root = mkdtempSync(path.join(tmpdir(), "rewrite-imports-"));
		mkdirSync(path.join(root, "app", "src"), { recursive: true });
		mkdirSync(path.join(root, "app", "node_modules", "dep"), { recursive: true });
		mkdirSync(path.join(root, "app", "dist"), { recursive: true });
		writeFileSync(path.join(root, "app", "src", "a.ts"), 'import { config } from "@workspace/oxlint-config/base";\n');
		writeFileSync(path.join(root, "app", "src", "b.ts"), 'import { z } from "zod";\n');
		writeFileSync(path.join(root, "app", "src", "notes.md"), 'from "@workspace/oxlint-config"\n');
		writeFileSync(path.join(root, "app", "package.json"), '{ "devDependencies": { "@workspace/oxlint-config": "workspace:*" } }\n');
		writeFileSync(path.join(root, "app", "node_modules", "dep", "index.js"), 'require("@workspace/oxlint-config");\n');
		writeFileSync(path.join(root, "app", "dist", "a.js"), 'import "@workspace/oxlint-config";\n');
		return root;
	}

	it("rewrites the code and JSON under a folder, never installed or built files, and reports each file", () => {
		const root = scratchRepo();
		const lines: string[] = [];

		const code = rewriteImportsIn(root, ["--map", "@workspace/oxlint-config=@kit/oxlint-config", "app"], (line) => lines.push(line));

		expect(code).toBe(EXIT_OK);
		expect(readFileSync(path.join(root, "app", "src", "a.ts"), "utf8")).toBe('import { config } from "@kit/oxlint-config/base";\n');
		expect(readFileSync(path.join(root, "app", "package.json"), "utf8")).toContain('"@kit/oxlint-config"');
		expect(readFileSync(path.join(root, "app", "src", "notes.md"), "utf8")).toContain("@workspace/oxlint-config");
		expect(readFileSync(path.join(root, "app", "node_modules", "dep", "index.js"), "utf8")).toContain("@workspace/oxlint-config");
		expect(readFileSync(path.join(root, "app", "dist", "a.js"), "utf8")).toContain("@workspace/oxlint-config");
		expect(lines).toStrictEqual(["app/package.json: 1", "app/src/a.ts: 1", "Rewrote 2 specifier(s) in 2 file(s)."]);
	});

	it("accepts a single file as a target, and ignores a single file it does not rewrite", () => {
		const root = scratchRepo();
		expect(filesUnder(path.join(root, "app", "src", "a.ts"))).toStrictEqual([path.join(root, "app", "src", "a.ts")]);
		expect(filesUnder(path.join(root, "app", "src", "notes.md"))).toStrictEqual([]);
	});

	it("prints the usage and exits 2 on bad arguments", () => {
		const lines: string[] = [];
		expect(rewriteImportsIn("/nowhere", ["--map"], (line) => lines.push(line))).toBe(EXIT_USAGE);
		expect(lines).toStrictEqual(["--map needs a value"]);
	});

	it("prints to standard output by default", () => {
		const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
		printLine("hello");
		expect(write).toHaveBeenCalledWith("hello\n");
		write.mockRestore();
	});
});
