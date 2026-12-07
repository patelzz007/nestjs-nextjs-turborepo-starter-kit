import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { kitContractProblems, stripComments } from "../ui-native-kit-contract.ts";

const COMPONENTS_DIR = path.resolve(import.meta.dirname, "../../../../../ui-native/src/components");

const COMPLIANT = `
import { cva } from "class-variance-authority";
export const buttonVariants = cva("flex-row", { variants: {} });
export const Button = React.memo(React.forwardRef<View, ButtonProps>(function Button() { return null; }));
`;

describe("kitContractProblems", () => {
	it("accepts a memoised, ref-forwarding, CVA-styled, tested component", () => {
		expect(kitContractProblems("button", COMPLIANT, true)).toStrictEqual([]);
	});

	it("flags a missing ref, memo, CVA and test", () => {
		const source = "export function Badge(): React.JSX.Element { return null; }";
		expect(kitContractProblems("badge", source, false)).toStrictEqual([
			"no React.forwardRef: every component forwards its ref",
			"Badge is a plain function: export React.memo(React.forwardRef(…))",
			"no cva(): style through a CVA variant function",
			"no test: add __tests__/badge.test.tsx",
		]);
	});

	it("flags an exported component constant that is not memoised, but not a context", () => {
		const source = `${COMPLIANT}\nexport const Chip = React.forwardRef(ChipImpl);\nexport const ChipContext = React.createContext(null);`;
		expect(kitContractProblems("button", source, true)).toStrictEqual(["Chip is not wrapped in React.memo"]);
	});

	it("flags hardcoded values, but not when a comment only names them", () => {
		const withValues = `${COMPLIANT}\nconst a = "w-[13px]"; const b = "#ffffff"; <View style={{ flex: 1 }} />; const c = "font-semibold";`;
		// The style literal is also an inline object in a JSX prop: five problems from four lines.
		expect(kitContractProblems("button", withValues, true)).toHaveLength(5);
		const inComments = `${COMPLIANT}\n// never "w-[13px]" or "font-semibold"\n/* no "#fff" */`;
		expect(kitContractProblems("button", inComments, true)).toStrictEqual([]);
	});

	it("flags an object or array literal created inline in a JSX prop", () => {
		expect(kitContractProblems("button", `${COMPLIANT}\n<Pressable accessibilityState={{ disabled: true }} />`, true)).toStrictEqual([
			"an object or array literal in a JSX prop: hoist it to a constant or useMemo",
		]);
		expect(kitContractProblems("button", `${COMPLIANT}\n<View hitSlop={[4]} />`, true)).toHaveLength(1);
		expect(kitContractProblems("button", `${COMPLIANT}\n<Pressable accessibilityState={accessibilityState} />`, true)).toStrictEqual([]);
	});

	it("lets a listed composite skip CVA only while it composes its kit component", () => {
		const composite = 'import { Input } from "./input";\nexport const TextField = React.memo(React.forwardRef(function TextField() { return null; }));';
		expect(kitContractProblems("text-field", composite, true)).toStrictEqual([]);
		expect(kitContractProblems("text-field", composite.replace('"./input"', '"./other"'), true)).toStrictEqual(["a composite without cva() must compose ./input"]);
	});

	it("keeps URLs and strings with // intact when stripping comments", () => {
		expect(stripComments('const url = "https://example.com"; // note')).toBe('const url = "https://example.com"; ');
	});
});

/** A component file's import or re-export of its own implementation under `src/internal/` (plan F-10 façades). */
const INTERNAL_MODULE = /from "(?<module>\.\.\/internal\/[^"]+)"/gu;
/** An `export` keyword before a declaration: internal modules export their parts to each other, not to products. */
const EXPORT_KEYWORD = /^export (?=(?:const|function|class|type|interface|async|default)\b)/gmu;

/** The source of an internal module named without its extension (`../internal/chart/bar-chart`). */
function internalSource(module: string): string {
	const base = path.resolve(COMPONENTS_DIR, module);
	const file = [`${base}.tsx`, `${base}.ts`].find((candidate) => existsSync(candidate));
	if (file === undefined) {
		throw new Error(`${module} does not exist`);
	}
	return readFileSync(file, "utf8");
}

/**
 * A component's whole implementation: its file plus every `internal/` module it imports or re-exports. A façade that
 * re-exports its charts from `internal/chart/` is held to the contract through the files that implement them. The
 * internal modules are read as the private part of one file — as they were before the split — so the token, CVA and
 * inline-literal rules cover them, while "every exported component is memo(forwardRef)" stays about the public file.
 */
function implementationSource(file: string): string {
	const source = readFileSync(path.join(COMPONENTS_DIR, file), "utf8");
	const modules = new Set([...source.matchAll(INTERNAL_MODULE)].map((match) => match.groups?.module ?? ""));
	return [source, ...[...modules].map((module: string): string => internalSource(module).replace(EXPORT_KEYWORD, ""))].join("\n");
}

describe("packages/ui-native components", () => {
	const files = readdirSync(COMPONENTS_DIR).filter((file) => file.endsWith(".tsx"));

	it("has components to check", () => {
		expect(files.length).toBeGreaterThan(0);
	});

	it("reads a façade's implementation from the internal modules it names, and refuses a missing one", () => {
		expect(implementationSource("chart.tsx")).toContain("cva(");
		expect(() => internalSource("../internal/chart/no-such-chart")).toThrow("does not exist");
	});

	it.each(files)("%s meets the kit contract", (file) => {
		const name = file.replace(/\.tsx$/u, "");
		const hasTest = existsSync(path.join(COMPONENTS_DIR, "__tests__", `${name}.test.tsx`));
		expect(kitContractProblems(name, implementationSource(file), hasTest)).toStrictEqual([]);
	});
});
