import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { groupTestFiles, type ImportAlias, ISOLATION_MARKERS, isolatedAndSharedProjects, isolationReasons, resolveLocalImport, workspacePackageAliases } from "../index";

describe("isolationReasons", () => {
	it.each([
		['vi.mock("../prisma.service", () => ({}));', "replaces a module"],
		['vi.doMock("resend");', "replaces a module"],
		["vi.resetModules();", "replaces a module"],
		['vi.stubEnv("TZ", "UTC");', "stubs an env var or a global"],
		['vi.stubGlobal("matchMedia", desktopMediaQueryList);', "stubs an env var or a global"],
		["vi.useFakeTimers();", "fakes the clock"],
		["vi.setSystemTime(new Date(0));", "fakes the clock"],
		['process.env.APP_NAME = "x";', "writes to process.env"],
		['process.env["APP_NAME"] = "x";', "writes to process.env"],
		["delete process.env.APP_NAME;", "writes to process.env"],
		["globalThis.IS_REACT_ACT_ENVIRONMENT = true;", "writes to a global object"],
		["window.scrollTo = scrollTo;", "writes to a global object"],
		['document.cookie = "a=b";', "writes to a global object"],
		['document.title = "x";', "writes to a global object"],
		['Object.defineProperty(window, "location", { value: fake });', "writes to a global object"],
		['Object.defineProperty(navigator, "clipboard", { value: fake });', "writes to a global object"],
		["Object.assign(navigator, { clipboard });", "writes to a global object"],
		['vi.spyOn(console, "error");', "spies on a global object"],
		['vi.spyOn(Date, "now");', "spies on a global object"],
		['vi.spyOn(window, "open");', "spies on a global object"],
		['vi.spyOn(localStorage, "setItem");', "spies on a global object"],
		["Element.prototype.scrollIntoView = vi.fn();", "changes a built-in prototype"],
		["HTMLElement.prototype.setPointerCapture = vi.fn();", "changes a built-in prototype"],
		['Object.defineProperty(Element.prototype, "getAnimations", { value: none });', "changes a built-in prototype"],
		['vi.spyOn(Element.prototype, "getBoundingClientRect");', "changes a built-in prototype"],
	])("isolates %s", (source: string, reason: string) => {
		expect(isolationReasons(source).join(" | ")).toContain(reason);
	});

	it.each([
		["reads an env var", "const name = process.env.APP_NAME;"],
		["compares one", 'if (process.env.APP_NAME === "x") {}'],
		["compares one loosely", 'expect(process.env.APP_NAME == "x")'],
		["makes a mock function", "const send = vi.fn();"],
		["spies on its own object", 'vi.spyOn(service, "send");'],
		["spies on an object whose name only starts like a global", 'vi.spyOn(windowManager, "open");'],
		["reads globalThis", "const gc = globalThis.gc;"],
		["reads the document", 'document.querySelector("[aria-busy]");'],
		["writes to a property of its own object named like a global", 'state.window.title = "x";'],
		["uses vi.mocked", "vi.mocked(send).mockResolvedValue(undefined);"],
		["reads a prototype", "const original = Element.prototype.scrollIntoView;"],
		["writes to its own class's prototype through an instance", "widget.prototype = template;"],
	])("shares the modules of a file that %s", (_case: string, source: string) => {
		expect(isolationReasons(source)).toEqual([]);
	});

	it("gives every reason a file has", () => {
		expect(isolationReasons('vi.mock("x");\nvi.useFakeTimers();')).toHaveLength(2);
	});

	it("has a distinct reason per marker", () => {
		const reasons = ISOLATION_MARKERS.map((marker): string => marker.reason);

		expect(new Set(reasons).size).toBe(reasons.length);
	});
});

describe("grouping a workspace's test files", () => {
	let root = "";

	/** Writes `source` to `file` under the scratch root, creating its folders. */
	function write(file: string, source: string): void {
		mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
		writeFileSync(path.join(root, file), source);
	}

	beforeEach((): void => {
		root = mkdtempSync(path.join(tmpdir(), "vitest-isolation-"));
	});

	afterEach((): void => {
		rmSync(root, { recursive: true, force: true });
	});

	it("splits the files every glob matches, once each, sorted, and skips what no glob matches", () => {
		write("src/b/__tests__/b.spec.ts", "it('b', () => {});");
		write("src/a/__tests__/a.spec.ts", 'vi.mock("x");');
		write("scripts/__tests__/s.spec.ts", "vi.useFakeTimers();");
		write("e2e/auth.e2e-spec.ts", "it('e2e', () => {});");
		write("src/a/a.ts", 'vi.mock("x");');

		expect(groupTestFiles(root, ["src/**/*.spec.ts", "scripts/**/*.spec.ts", "src/a/**/*.spec.ts"])).toEqual({
			isolated: ["scripts/__tests__/s.spec.ts", "src/a/__tests__/a.spec.ts"],
			shared: ["src/b/__tests__/b.spec.ts"],
		});
	});

	it("never reads test files from dependencies or build output", () => {
		write("node_modules/pkg/__tests__/x.test.ts", "it('x', () => {});");
		write(".next/server/__tests__/x.test.ts", "it('x', () => {});");
		write("dist/__tests__/x.test.ts", "it('x', () => {});");
		write("lib/__tests__/x.test.ts", "it('x', () => {});");

		expect(groupTestFiles(root, ["**/__tests__/**/*.test.ts"])).toEqual({ isolated: [], shared: ["lib/__tests__/x.test.ts"] });
	});

	it("resolves relative and aliased imports to the file they name, and nothing else", () => {
		write("lib/a.ts", "");
		write("lib/b.tsx", "");
		write("lib/c/index.ts", "");
		const from = path.join(root, "x.ts");
		const aliases: readonly ImportAlias[] = [{ prefix: "@/", directory: root }];

		expect(resolveLocalImport("./lib/a", from, aliases)).toBe(path.join(root, "lib/a.ts"));
		expect(resolveLocalImport("./lib/a.js", from, aliases)).toBe(path.join(root, "lib/a.ts"));
		expect(resolveLocalImport("@/lib/b", from, aliases)).toBe(path.join(root, "lib/b.tsx"));
		expect(resolveLocalImport("./lib/c", from, aliases)).toBe(path.join(root, "lib/c/index.ts"));
		expect(resolveLocalImport("./lib/missing", from, aliases)).toBeUndefined();
		expect(resolveLocalImport("react", from, aliases)).toBeUndefined();
		expect(resolveLocalImport("@workspace/ui/lib/a", from, aliases)).toBeUndefined();
	});

	it("maps each workspace package's name to its src folder, sorted", () => {
		write("packages/ui/package.json", JSON.stringify({ name: "@workspace/ui" }));
		write("packages/client/package.json", JSON.stringify({ name: "@workspace/client" }));
		write("apps/web/package.json", JSON.stringify({ name: "web" }));

		expect(workspacePackageAliases(root)).toEqual([
			{ prefix: "@workspace/client/", directory: path.join(root, "packages/client/src") },
			{ prefix: "@workspace/ui/", directory: path.join(root, "packages/ui/src") },
		]);
		expect(workspacePackageAliases(path.join(root, "missing"))).toEqual([]);
	});

	it("refuses a workspace package with no name", () => {
		write("packages/broken/package.json", JSON.stringify({ version: "1.0.0" }));

		expect(() => workspacePackageAliases(root)).toThrow();
	});

	it("finds nothing where there are no test files", () => {
		expect(groupTestFiles(root, ["**/*.test.ts"])).toEqual({ isolated: [], shared: [] });
	});

	it("isolates a test whose helper (imported directly or through another module) changes global state", () => {
		write("testing/fixtures.tsx", 'Object.defineProperty(Element.prototype, "getAnimations", { value: none });\nexport const fixture = 1;');
		write("testing/index.ts", 'export * from "./fixtures";');
		write("testing/plain.ts", "export const plain = 1;");
		write("a/__tests__/direct.test.tsx", 'import { fixture } from "../../testing/fixtures";');
		write("a/__tests__/through.test.tsx", 'import { fixture } from "../../testing";');
		write("a/__tests__/aliased.test.tsx", 'import { fixture } from "@/testing/fixtures";');
		write("a/__tests__/lazy.test.tsx", 'const { fixture } = await import("../../testing/fixtures.js");');
		write("a/__tests__/plain.test.tsx", 'import { plain } from "../../testing/plain";\nimport { render } from "@testing-library/react";');

		expect(groupTestFiles(root, ["**/__tests__/**/*.test.tsx"], [{ prefix: "@/", directory: root }])).toEqual({
			isolated: ["a/__tests__/aliased.test.tsx", "a/__tests__/direct.test.tsx", "a/__tests__/lazy.test.tsx", "a/__tests__/through.test.tsx"],
			shared: ["a/__tests__/plain.test.tsx"],
		});
	});

	it("follows an import cycle without looping, and still finds the change in it", () => {
		write("one.ts", 'import "./two";');
		write("two.ts", 'import "./one";\nwindow.scrollTo = stub;');
		write("cycle.test.ts", 'import "./one";');

		expect(groupTestFiles(root, ["*.test.ts"]).isolated).toEqual(["cycle.test.ts"]);
	});

	it("makes an isolated and a shared project, extending the workspace config", () => {
		write("a.test.ts", 'vi.mock("x");');
		write("b.test.ts", "it('b', () => {});");

		expect(isolatedAndSharedProjects(root, ["*.test.ts"])).toEqual([
			{ extends: true, test: { name: "isolated", include: ["a.test.ts"], isolate: true } },
			{ extends: true, test: { name: "shared", include: ["b.test.ts"], isolate: false } },
		]);
	});

	it("leaves out a project that would have no files", () => {
		write("b.test.ts", "it('b', () => {});");

		expect(isolatedAndSharedProjects(root, ["*.test.ts"]).map((project): string => project.test.name)).toEqual(["shared"]);
		expect(isolatedAndSharedProjects(path.join(root, "missing"), ["*.test.ts"])).toEqual([]);
	});
});
