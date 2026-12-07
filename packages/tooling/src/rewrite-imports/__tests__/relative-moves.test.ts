import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { mergeDuplicateImports, movedSpecifier, parseMoves, rewriteRelativeMoves } from "../relative-moves.ts";
import { EXIT_OK, EXIT_USAGE, parseArguments, rewriteImportsIn } from "../run.ts";

const ROOT = "/repo";
const MOVES = [
	{ from: "/repo/apps/api/src/platform/application", to: "@kit/core" },
	{ from: "/repo/apps/api/src/platform/domain/aggregate-root", to: "@kit/core" },
];
const IMPORTER = "/repo/apps/api/src/contexts/payments/application/services/payments.service.ts";

describe("movedSpecifier", () => {
	it("names the package for a relative import that resolves on or under a moved path, at any depth, with or without an extension", () => {
		expect(movedSpecifier(IMPORTER, "../../../../platform/application/actor-context", MOVES)).toBe("@kit/core");
		expect(movedSpecifier(IMPORTER, "../../../../platform/application/errors/app-error.ts", MOVES)).toBe("@kit/core");
		expect(movedSpecifier(IMPORTER, "../../../../platform/domain/aggregate-root", MOVES)).toBe("@kit/core");
		expect(movedSpecifier("/repo/apps/api/src/main.ts", "./platform/application", MOVES)).toBe("@kit/core");
	});

	it("leaves an import that does not reach a moved path, including a sibling whose name only starts the same", () => {
		expect(movedSpecifier(IMPORTER, "../ports/payment-ids.port", MOVES)).toBeNull();
		expect(movedSpecifier(IMPORTER, "../../../../platform/domain/aggregate-root-extra", MOVES)).toBeNull();
		expect(movedSpecifier(IMPORTER, "../../../../platform/applications/x", MOVES)).toBeNull();
	});
});

describe("rewriteRelativeMoves", () => {
	it("rewrites every kind of relative specifier that reached the moved code, and merges the imports it duplicated", () => {
		const source = [
			'import { Injectable } from "@nestjs/common";',
			'import type { ActorContext } from "../../../../platform/application/actor-context";',
			'import type { Clock } from "../../../../platform/application/clock.port";',
			'import { NotFoundError } from "../../../../platform/application/errors/app-error";',
			'import { AggregateRoot } from "../../../../platform/domain/aggregate-root";',
			'import { PaymentIds } from "../ports/payment-ids.port";',
			'vi.mock("../../../../platform/application/clock.port");',
			"",
		].join("\n");

		const result = rewriteRelativeMoves(IMPORTER, source, MOVES);

		expect(result.changes).toBe(5);
		expect(result.text).toBe(
			[
				'import { Injectable } from "@nestjs/common";',
				'import { type ActorContext, type Clock, NotFoundError, AggregateRoot } from "@kit/core";',
				'import { PaymentIds } from "../ports/payment-ids.port";',
				'vi.mock("@kit/core");',
				"",
			].join("\n"),
		);
	});

	it("leaves a file with nothing to rewrite byte for byte", () => {
		const source = 'import { a } from "./a";\nimport { b } from "./a";\n';
		expect(rewriteRelativeMoves(IMPORTER, source, MOVES)).toStrictEqual({ text: source, changes: 0 });
	});
});

describe("mergeDuplicateImports", () => {
	it("folds later named imports of a module into its first, type imports as inline `type` bindings, dropping repeated names", () => {
		const source = 'import { a, b } from "x";\nimport type { T } from "x";\nimport {\n\tb,\n\tc,\n} from "x";\nimport { z } from \'y\';\nimport type { U } from "x";';
		expect(mergeDuplicateImports(source)).toBe("import { a, b, type T, c, type U } from \"x\";\nimport { z } from 'y';\n");
	});

	it("keeps a module imported for types only as one `import type`", () => {
		expect(mergeDuplicateImports('import type { A } from "m";\nimport type { B, A } from "m";\n')).toBe('import type { A, B } from "m";\n');
	});

	it("leaves default, namespace and side-effect imports, and single imports, as they are", () => {
		const source = 'import x from "x";\nimport * as y from "x";\nimport "x";\nimport {\n\tonly,\n} from "z";\n';
		expect(mergeDuplicateImports(source)).toBe(source);
	});
});

describe("parseMoves", () => {
	it("resolves each moved path against the repository root, without its extension", () => {
		expect(parseMoves(ROOT, ["apps/api/src/platform/application=@kit/core", "apps/api/src/x.ts=@kit/x"])).toStrictEqual({
			moves: [
				{ from: "/repo/apps/api/src/platform/application", to: "@kit/core" },
				{ from: "/repo/apps/api/src/x", to: "@kit/x" },
			],
		});
	});

	it("names an argument that is not path=package", () => {
		expect(parseMoves(ROOT, ["no-equals"])).toStrictEqual({ error: '--move needs <path>=<package>, got "no-equals"' });
	});
});

describe("the --move option", () => {
	it("is read beside --map, and needs a value", () => {
		expect(parseArguments(["--move", "a=@kit/a", "apps"])).toStrictEqual({ rewrites: [], moves: ["a=@kit/a"], targets: ["apps"] });
		expect(parseArguments(["apps", "--move"])).toStrictEqual({ error: "--move needs a value" });
	});

	it("rewrites the moved code's importers on disk, leaving JSON alone, and refuses a bad move", () => {
		const root = mkdtempSync(path.join(tmpdir(), "relative-moves-"));
		mkdirSync(path.join(root, "apps", "api", "src", "contexts"), { recursive: true });
		const importer = path.join(root, "apps", "api", "src", "contexts", "a.ts");
		writeFileSync(importer, 'import { clock } from "../platform/application/clock.port";\n');
		writeFileSync(path.join(root, "apps", "api", "src", "contexts", "b.json"), '{ "x": "../platform/application" }\n');
		const lines: string[] = [];

		expect(rewriteImportsIn(root, ["--move", "apps/api/src/platform/application=@kit/core", "apps"], (line) => lines.push(line))).toBe(EXIT_OK);
		expect(readFileSync(importer, "utf8")).toBe('import { clock } from "@kit/core";\n');
		expect(lines).toStrictEqual(["apps/api/src/contexts/a.ts: 1", "Rewrote 1 specifier(s) in 1 file(s)."]);

		expect(rewriteImportsIn(root, ["--move", "nonsense", "apps"], (line) => lines.push(line))).toBe(EXIT_USAGE);
		expect(lines.at(-1)).toBe('--move needs <path>=<package>, got "nonsense"');
	});
});
