import { describe, expect, it } from "vitest";

import { config as baseConfig } from "../oxlint/base.js";
import { NESTJS_PLUGIN } from "../oxlint/js-plugins.js";
import { nestjsConfig } from "../oxlint/nestjs.js";
import { effectRestrictedSyntaxRules, restrictedSyntaxRules } from "../oxlint/restricted-syntax-rules.js";
import { nestjsRules } from "../oxlint/rules/nestjs.js";
import { isolatedConfig, lintAsIf } from "../oxlint/testing.js";

const EXPORTED_CONFIGS = [
	["base", baseConfig],
	["nestjs", nestjsConfig],
];

const OXLINT_WARN_SEVERITIES = new Set(["warn", 1]);

/** Every rule entry a config sets — top level and in every override — as [ruleName, entry]. */
function ruleEntries(config) {
	return [config.rules ?? {}, ...(config.overrides ?? []).map((override) => override.rules ?? {})].flatMap((rules) => Object.entries(rules));
}

/** Every rule a config sets to "warn" (string or numeric form, bare or as the first entry of an options array). */
function findWarnRules(config) {
	return ruleEntries(config)
		.filter(([, entry]) => OXLINT_WARN_SEVERITIES.has([entry].flat().at(0)))
		.map(([ruleName]) => ruleName);
}

/** What oxlint reports for `code` linted as `filePath` under `config` (in a temp directory). */
function reports(config, code, filePath) {
	return lintAsIf(config, { [filePath]: code })[filePath] ?? [];
}

/** The rule ids oxlint reports for `code` linted as `filePath` under `config`. */
function ruleIds(config, code, filePath) {
	return reports(config, code, filePath).map((report) => report.ruleId);
}

describe("kit oxlint configs: every rule is an error, never a warning (rules/00)", () => {
	it.each(EXPORTED_CONFIGS)("%s sets no rule to warn", (_name, config) => {
		expect(findWarnRules(config)).toEqual([]);
	});

	it.each(EXPORTED_CONFIGS)("%s turns every category off, so only the explicit rule lists apply", (_name, config) => {
		expect(Object.values(config.categories)).toEqual(["off", "off", "off", "off", "off", "off", "off"]);
	});

	it("detects a warn rule in both string and numeric form (guards the check itself)", () => {
		expect(findWarnRules({ rules: { a: "warn", c: 1, d: "error", e: "off" }, overrides: [{ files: ["x"], rules: { b: ["warn", {}] } }] })).toEqual(["a", "c", "b"]);
	});

	it("names no repository layout: import boundaries are each repository's own", () => {
		expect(ruleEntries(baseConfig).map(([ruleName]) => ruleName)).not.toContain("workspace/restricted-imports");
		expect(ruleEntries(nestjsConfig).map(([ruleName]) => ruleName)).not.toContain("workspace/restricted-imports");
	});
});

const RESTRICTED_SYNTAX_ONLY = isolatedConfig({ rules: { "workspace/restricted-syntax": restrictedSyntaxRules } });

/** Messages from ONLY the base config's restricted-syntax rule (the type-keyword and cast bans). */
function restrictedSyntaxMessages(code) {
	return reports(RESTRICTED_SYNTAX_ONLY, code, "fixture.ts").map((report) => report.message);
}

describe("base config: `unknown` type keyword ban", () => {
	it.each([
		["a parameter", "export function parse(input: unknown): void {}"],
		["a variable annotation", "export const value: unknown = 1;"],
		["a generic argument", "export type Bag = Record<string, unknown>;"],
		["a return type", "export function load(): unknown { return 1; }"],
		["a non-error parameter of a .catch() callback", "promise.catch((error: Error, extra: unknown): void => {});"],
		["a .then() callback parameter", "promise.then((value: unknown): void => {});"],
	])("flags `unknown` in %s", (_position, code) => {
		expect(restrictedSyntaxMessages(code)).toEqual([expect.stringContaining("`unknown` type is banned")]);
	});

	it.each([
		["a catch-clause parameter", "try { run(); } catch (error: unknown) { report(error); }"],
		["the error parameter of a .catch() arrow callback", "promise.catch((error: unknown): void => { report(error); });"],
		["the error parameter of a .catch() function callback", "promise.catch(function onError(error: unknown): void { report(error); });"],
	])("allows `unknown` as %s", (_position, code) => {
		expect(restrictedSyntaxMessages(code)).toEqual([]);
	});
});

describe("base config: `never` type keyword ban", () => {
	it.each([
		["a parameter of an ordinary function", "export function fail(value: never): void {}"],
		["a Record value keyed by a plain type parameter", "export type NoExtra<K extends string> = Record<K, never>;"],
		["a variable annotation", "const exhaustive: never = value;"],
		["an arrow function return type", "export const stop = (): never => { throw new Error('x'); };"],
	])("flags `never` in %s", (_position, code) => {
		expect(restrictedSyntaxMessages(code)).toEqual([expect.stringContaining("`never` type is banned")]);
	});

	it("flags `never` as the first argument of a Record or as a Record value without an Exclude key set", () => {
		expect(restrictedSyntaxMessages("export type A = Record<never, string>;")).toEqual([expect.stringContaining("`never` type is banned")]);
		expect(restrictedSyntaxMessages("export type B<K extends string> = Record<Extract<K, 'a'>, never>;")).toEqual([expect.stringContaining("`never` type is banned")]);
	});

	it("allows the Record<Exclude<…>, never> key-exhaustiveness guard", () => {
		expect(restrictedSyntaxMessages("export type OnlyKnown<M, S> = M & Record<Exclude<keyof M, keyof S>, never>;")).toEqual([]);
	});

	it("allows the parameter and return type of an assertNever exhaustiveness helper", () => {
		expect(restrictedSyntaxMessages("function assertNeverStatus(value: never): never { throw new Error(String(value)); }")).toEqual([]);
	});
});

const EFFECT_RESTRICTED_SYNTAX_ONLY = isolatedConfig({ rules: { "workspace/restricted-syntax": effectRestrictedSyntaxRules } });

/** Messages from ONLY the Effect kits' restricted-syntax rule. */
function effectRestrictedSyntaxMessages(code) {
	return reports(EFFECT_RESTRICTED_SYNTAX_ONLY, code, "fixture.ts").map((report) => report.message);
}

describe("Effect kits: `never` only as a type argument of a qualified Effect type (decision E2)", () => {
	it.each([
		["Effect.Effect<A, never, R>", "export type Fetch = Effect.Effect<string, never, HttpClient>;"],
		["Layer.Layer<A, never, R>", "export type Live = Layer.Layer<Client, never, Config>;"],
		["a function's return type", "export function load(): Effect.Effect<number, never, Db> { return program; }"],
		["Stream.Stream<A, never, R>", "export type Events = Stream.Stream<Event, never, Source>;"],
	])("allows `never` in %s", (_position, code) => {
		expect(effectRestrictedSyntaxMessages(code)).toEqual([]);
	});

	it.each([
		["a parameter", "export function fail(value: never): void {}"],
		["a variable annotation", "const exhaustive: never = value;"],
		["an unqualified Effect type (the import style the kits do not use)", "export type Fetch = Effect<string, never, HttpClient>;"],
		["a qualified type of another library", "export type Other = Zod.Schema<string, never>;"],
		["a nested position inside an Effect type argument", "export type Nested = Effect.Effect<Array<never>, Error, R>;"],
	])("still flags `never` in %s", (_position, code) => {
		expect(effectRestrictedSyntaxMessages(code)).toEqual([expect.stringContaining("`never` type is banned")]);
	});

	it("keeps the exhaustiveness exemptions", () => {
		expect(effectRestrictedSyntaxMessages("function assertNeverStatus(value: never): never { throw new Error(String(value)); }")).toEqual([]);
		expect(effectRestrictedSyntaxMessages("export type OnlyKnown<M, S> = M & Record<Exclude<keyof M, keyof S>, never>;")).toEqual([]);
	});

	it("keeps every other ban (as const, unknown)", () => {
		expect(effectRestrictedSyntaxMessages("export const tags = ['a'] as const;")).toEqual([expect.stringContaining("`as const` is banned")]);
		expect(effectRestrictedSyntaxMessages("export const value: unknown = 1;")).toEqual([expect.stringContaining("`unknown` type is banned")]);
	});

	it("leaves the strict rule unchanged: Effect.Effect<A, never, R> is still flagged outside an Effect kit", () => {
		expect(restrictedSyntaxMessages("export type Fetch = Effect.Effect<string, never, HttpClient>;")).toEqual([expect.stringContaining("`never` type is banned")]);
	});
});

describe("base config: cast and zod escape-hatch bans still apply", () => {
	it.each([
		["`as const`", "export const sizes = ['sm', 'md'] as const;", "`as const` is banned"],
		["z.unknown()", "export const schema = z.unknown();", "`z.any()` / `z.unknown()` / `z.never()` are banned"],
	])("flags %s", (_construct, code, expected) => {
		expect(restrictedSyntaxMessages(code)).toEqual([expect.stringContaining(expected)]);
	});
});

describe("base config: tenancy naming ban (MT-08)", () => {
	it.each([
		["a type name", "export interface OrganizationMember { readonly id: string }"],
		["a variable", "const organizationId = load();"],
		["a property key", "export const row = { organisationSlug: slug };"],
		["a function name", "export function loadOrganization(): void {}"],
		["a member access", "export const id = context.organizationId;"],
	])("flags %s that says organization", (_position, code) => {
		expect(restrictedSyntaxMessages(code)).toEqual([expect.stringContaining("Name the isolation boundary a tenant")]);
	});

	it.each([
		["UI copy", 'export const heading = "Your organization";'],
		["a web-platform autocomplete token", 'export const field = { autoComplete: "organization" };'],
		["a tenant identifier", "export interface TenantMember { readonly tenantId: string }"],
	])("allows %s", (_what, code) => {
		expect(restrictedSyntaxMessages(code)).toEqual([]);
	});
});

describe("base config: query-cache keys and unchecked z.custom", () => {
	it.each([
		["a literal invalidation key", 'queryClient.invalidateQueries({ queryKey: ["merchant", "kyb"] });'],
		["a literal removeQueries key", 'queryClient.removeQueries({ queryKey: ["a"], exact: true });'],
		["a literal setQueryData key", 'queryClient.setQueryData(["auth", "me"], data);'],
		["a literal getQueryData key", 'queryClient.getQueryData(["auth", "me"]);'],
	])("flags %s", (_what, code) => {
		expect(restrictedSyntaxMessages(code)).toEqual([expect.stringContaining("hand-type a query key")]);
	});

	it.each([
		["a registry scope key", "queryClient.invalidateQueries({ queryKey: apiRouter.auth.me.scopeKey(undefined) });"],
		["invalidating everything is a different rule (no key at all)", "queryClient.clear();"],
	])("allows %s", (_what, code) => {
		expect(restrictedSyntaxMessages(code)).toEqual([]);
	});

	it("flags an argumentless z.custom<T>() and allows one with a predicate", () => {
		expect(restrictedSyntaxMessages("export const schema = z.custom<Thing>();")).toEqual([expect.stringContaining("without a predicate")]);
		expect(restrictedSyntaxMessages("export const schema = z.custom<Thing>((value): value is Thing => value !== null);")).toEqual([]);
	});
});

describe("nestjs: every route declares its response", () => {
	const RULE = "nestjs/api-method-should-specify-api-response";
	/** The rule exactly as the shared NestJS config sets it (options included). */
	const NEST_RESPONSE_ONLY = isolatedConfig({ jsPlugins: [NESTJS_PLUGIN], rules: { [RULE]: nestjsRules[RULE] } });

	function controllerRuleIds(decorator) {
		const source = `
import { Controller, Get } from "@nestjs/common";
@Controller("reports")
export class ReportsController {
	${decorator}
	@Get("export")
	public async exportReport(): Promise<void> {}
}
`;
		return ruleIds(NEST_RESPONSE_ONLY, source, "reports.controller.ts");
	}

	it("keeps the Zod response decorators in the rule's options", () => {
		expect(nestjsRules[RULE]).toEqual(["error", { additionalCustomApiResponseDecorators: ["ZodResponse", "ZodPaginatedResponse", "ZodRawResponse", "ZodFileResponse"] }]);
	});

	it.each(["@ZodResponse(ReportSchema)", "@ZodPaginatedResponse(ReportSchema)", "@ZodRawResponse(ReportSchema)", "@ZodFileResponse(contract.response)"])(
		"accepts a route documented by %s",
		(decorator) => {
			expect(controllerRuleIds(decorator)).toEqual([]);
		},
	);

	it("still fails a route with no response decorator", () => {
		expect(controllerRuleIds("")).toContain(RULE);
	});
});

describe("base config: runtime type checks belong to zod (rules/28)", () => {
	it.each([
		["a typeof comparison on a variable", 'if (typeof value === "string") run();'],
		["a typeof comparison on a member expression", 'if (typeof item.checked !== "boolean") run();'],
		["a typeof on the right-hand side", 'if ("number" === typeof count) run();'],
		["a typeof switch", "switch (typeof value) { default: break; }"],
		["a stored typeof result", "const kind = typeof value;"],
		["an environment probe", 'const isServer = typeof window === "undefined";'],
	])("flags %s", (_what, code) => {
		expect(restrictedSyntaxMessages(code)).toEqual([expect.stringContaining("runtime `typeof` operator is banned")]);
	});

	it("allows type-position typeof (z.infer, ReturnType)", () => {
		expect(restrictedSyntaxMessages("export type Order = z.infer<typeof OrderSchema>;")).toEqual([]);
		expect(restrictedSyntaxMessages("let spy: MockInstance<typeof console.error>;")).toEqual([]);
	});

	it("flags Array.isArray and Object.prototype.toString tag sniffing", () => {
		expect(restrictedSyntaxMessages("if (Array.isArray(value)) run();")).toEqual([expect.stringContaining("`Array.isArray` is banned")]);
		expect(restrictedSyntaxMessages("const tag = Object.prototype.toString.call(value);")).toEqual([expect.stringContaining("tag sniffing")]);
	});
});

describe("base config: numeric-literal index access (rules/27)", () => {
	it.each([
		["a plain index", "const first = items[0];"],
		["an optional index", "const second = items?.[1];"],
		["an index on a call result", 'const head = text.split(",")[0];'],
		["an index assignment", "row[0] = 1;"],
	])("flags %s", (_what, code) => {
		expect(restrictedSyntaxMessages(code)).toEqual([expect.stringContaining("Numeric-literal index access")]);
	});

	it.each([
		["a named slot", "const first = items[LIST_SLOT_INDEX.first];"],
		["destructuring", "const [first] = items;"],
		["a loop variable", "const item = items[index];"],
		["a string key", 'const value = record["0"];'],
		["a named capture group", "const year = match.groups?.year;"],
	])("allows %s", (_what, code) => {
		expect(restrictedSyntaxMessages(code)).toEqual([]);
	});
});
