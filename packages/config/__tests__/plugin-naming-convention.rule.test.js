// `workspace/naming-convention`, run in this process by oxlint's own RuleTester: every format, underscore and affix
// option, `custom` and `filter`, each modifier, each selector and the precedence between selectors.
import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import namingConvention from "../oxlint/plugin/naming-convention.js";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } } });

/** One option list's valid and invalid snippets; each invalid snippet names the message ids it reports, in order. */
function run(name, options, valid, invalid) {
	tester.run(name, namingConvention, {
		valid: valid.map((code) => ({ code, options })),
		invalid: invalid.map(([code, ...messageIds]) => ({ code, options, errors: messageIds.map((messageId) => ({ messageId })) })),
	});
}

const variable = (format, extra = {}) => [{ selector: "variable", format, ...extra }];

describe("formats", () => {
	run("camelCase", variable(["camelCase"]), ["const fooBar = 1;"], [["const Foo_bar = 1;", "doesNotMatchFormat"]]);
	run(
		"strictCamelCase",
		variable(["strictCamelCase"]),
		["const fooBar = 1;", "const a = 1;"],
		[
			["const fooBAR = 1;", "doesNotMatchFormat"],
			["const foo_bar = 1;", "doesNotMatchFormat"],
		],
	);
	run("PascalCase", variable(["PascalCase"]), ["const FooBar = 1;"], [["const fooBar = 1;", "doesNotMatchFormat"]]);
	run(
		"StrictPascalCase",
		variable(["StrictPascalCase"]),
		["const FooBar = 1;"],
		[
			["const FOOBar = 1;", "doesNotMatchFormat"],
			["const Foo_Bar = 1;", "doesNotMatchFormat"],
		],
	);
	run(
		"snake_case",
		variable(["snake_case"]),
		["const foo_bar = 1;"],
		[
			["const foo__bar = 1;", "doesNotMatchFormat"],
			["const fooBar = 1;", "doesNotMatchFormat"],
			["const foo_ = 1;", "doesNotMatchFormat"],
		],
	);
	run("UPPER_CASE", variable(["UPPER_CASE"]), ["const FOO_BAR = 1;"], [["const FOO__BAR = 1;", "doesNotMatchFormat"]]);
	run("one of several formats", variable(["camelCase", "UPPER_CASE"]), ["const fooBar = 1;", "const FOO_BAR = 1;"], [["const Foo = 1;", "doesNotMatchFormat"]]);
	run("no format", variable(null), ["const Any_Name__ = 1;"], []);
	// An underscore the underscore options did not trim is part of the name, and no strict or underscored format allows one first.
	run("strictCamelCase with a leading underscore", variable(["strictCamelCase"]), [], [["const _fooBar = 1;", "doesNotMatchFormat"]]);
	run("snake_case with a leading underscore", variable(["snake_case"]), [], [["const _foo_bar = 1;", "doesNotMatchFormat"]]);
});

describe("unnamed declarations", () => {
	run(
		"an anonymous function or class has no name to check",
		[{ selector: ["function", "class"], format: ["PascalCase"] }],
		["export default function () {}", "export default class {}"],
		[],
	);
});

describe("a meta selector ranks below a specific one, in either order", () => {
	run(
		"default first",
		[
			{ selector: "default", format: ["camelCase"] },
			{ selector: "variable", format: ["UPPER_CASE"] },
		],
		["const FOO = 1;"],
		[["const foo = 1;", "doesNotMatchFormat"]],
	);
	run(
		"default last",
		[
			{ selector: "variable", format: ["UPPER_CASE"] },
			{ selector: "default", format: ["camelCase"] },
		],
		["const FOO = 1;"],
		[["const foo = 1;", "doesNotMatchFormat"]],
	);
});

describe("double trailing underscores", () => {
	run("trailing requireDouble", variable(["camelCase"], { trailingUnderscore: "requireDouble" }), ["const foo__ = 1;"], [["const foo = 1;", "missingUnderscore"]]);
});

describe("formats, continued", () => {
	run("an empty format list", variable([]), ["const Any_Name__ = 1;"], []);
});

describe("underscores", () => {
	run("leading allow", variable(["camelCase"], { leadingUnderscore: "allow" }), ["const _foo = 1;", "const foo = 1;"], [["const __foo = 1;", "doesNotMatchFormatTrimmed"]]);
	run(
		"leading allowDouble",
		variable(["camelCase"], { leadingUnderscore: "allowDouble" }),
		["const __foo = 1;", "const foo = 1;"],
		[["const _foo = 1;", "doesNotMatchFormat"]],
	);
	run("leading allowSingleOrDouble", variable(["camelCase"], { leadingUnderscore: "allowSingleOrDouble" }), ["const __foo = 1;", "const _foo = 1;", "const foo = 1;"], []);
	run("leading forbid", variable(["camelCase"], { leadingUnderscore: "forbid" }), ["const foo = 1;"], [["const _foo = 1;", "unexpectedUnderscore"]]);
	run("leading require", variable(["camelCase"], { leadingUnderscore: "require" }), ["const _foo = 1;"], [["const foo = 1;", "missingUnderscore"]]);
	run("leading requireDouble", variable(["camelCase"], { leadingUnderscore: "requireDouble" }), ["const __foo = 1;"], [["const _foo = 1;", "missingUnderscore"]]);
	run(
		"trailing allow and forbid",
		[
			{ selector: "variable", format: ["camelCase"], trailingUnderscore: "allow" },
			{ selector: "function", format: ["camelCase"], trailingUnderscore: "forbid" },
		],
		["const foo_ = 1;"],
		[["function bar_() {}", "unexpectedUnderscore"]],
	);
});

describe("prefixes, suffixes, custom and filter", () => {
	run(
		"prefix",
		variable(["PascalCase"], { prefix: ["is", "has"] }),
		["const isReady = true;", "const hasItems = true;"],
		[
			["const ready = true;", "missingAffix"],
			["const isready = true;", "doesNotMatchFormatTrimmed"],
		],
	);
	run("suffix", variable(["camelCase"], { suffix: ["Id"] }), ["const userId = 1;"], [["const user = 1;", "missingAffix"]]);
	run("empty affix lists", variable(["camelCase"], { prefix: [], suffix: [] }), ["const user = 1;"], []);
	run(
		"custom not matching",
		[{ selector: "interface", format: ["PascalCase"], custom: { regex: "^I[A-Z]", match: false } }],
		["interface Shape {}"],
		[["interface IShape {}", "satisfyCustom"]],
	);
	run(
		"custom matching",
		[{ selector: "typeAlias", format: ["PascalCase"], custom: { regex: "Props$", match: true } }],
		["type ButtonProps = {};"],
		[["type Button = {};", "satisfyCustom"]],
	);
	run(
		"filter as text and as a regex",
		[
			{ selector: "variable", format: null, filter: "^__" },
			{ selector: "variable", format: null, filter: { regex: "^(data-|aria-)", match: true } },
			{ selector: "variable", format: ["camelCase"] },
		],
		["const __dirname2 = 1;", "const fooBar = 1;"],
		[["const Foo = 1;", "doesNotMatchFormat"]],
	);
});

describe("modifiers and precedence", () => {
	run(
		"static readonly class properties outrank plain ones",
		[
			{ selector: "classProperty", format: ["camelCase"] },
			{ selector: "classProperty", modifiers: ["static", "readonly"], format: ["UPPER_CASE"] },
		],
		["class A { static readonly MAX_SIZE = 1; size = 2; }"],
		[["class A { static readonly maxSize = 1; }", "doesNotMatchFormat"]],
	);
	run(
		"accessibility, #private and override",
		[
			{ selector: "memberLike", format: ["camelCase"] },
			{ selector: "memberLike", modifiers: ["private"], format: ["camelCase"], leadingUnderscore: "require" },
			{ selector: "memberLike", modifiers: ["protected"], format: ["camelCase"], leadingUnderscore: "forbid" },
			{ selector: "memberLike", modifiers: ["#private"], format: ["camelCase"] },
			{ selector: "memberLike", modifiers: ["override"], format: ["camelCase"], suffix: ["Override"] },
		],
		["class A extends B { private _x = 1; protected y = 2; #z = 3; override fooOverride() {} }"],
		[
			["class A { private x = 1; }", "missingUnderscore"],
			["class A extends B { override foo() {} }", "missingAffix"],
		],
	);
	run(
		"abstract classes and members",
		[
			{ selector: "class", format: ["PascalCase"] },
			{ selector: "class", modifiers: ["abstract"], format: ["PascalCase"], prefix: ["Abstract"] },
			{ selector: "memberLike", format: ["camelCase"] },
			{ selector: "memberLike", modifiers: ["abstract"], format: ["camelCase"], suffix: ["Impl"] },
		],
		["abstract class AbstractShape { abstract areaImpl(): number; abstract sideImpl: number; abstract accessor sizeImpl: number; }", "class Shape {}"],
		[
			["abstract class Shape {}", "missingAffix"],
			["abstract class AbstractShape { abstract area(): number; }", "missingAffix"],
		],
	);
	run(
		"names that need quotes fail every format unless a requiresQuotes option allows them",
		[
			{ selector: "objectLiteralProperty", format: ["camelCase"] },
			{ selector: "objectLiteralProperty", modifiers: ["requiresQuotes"], format: null },
			{ selector: "typeProperty", format: ["camelCase"] },
			{ selector: "enumMember", format: ["PascalCase"] },
		],
		['const headers = { "Content-Type": "json", accept: "json" };'],
		[
			["const options = { Foo: 1 };", "doesNotMatchFormat"],
			['enum E { "a-b" = 1 }', "doesNotMatchFormat"],
			['type T = { "x-id": string };', "doesNotMatchFormat"],
			['type T = { readonly "Bad Key": string };', "doesNotMatchFormat"],
		],
	);
	run(
		"an individual selector outranks method and property, which outrank other meta-selectors",
		[
			{ selector: "default", format: ["camelCase"] },
			{ selector: "typeLike", format: ["PascalCase"] },
			{ selector: "property", format: ["snake_case"] },
			{ selector: "method", format: ["PascalCase"] },
			{ selector: ["classProperty", "objectLiteralProperty"], format: ["UPPER_CASE"] },
			{ selector: "variableLike", format: ["camelCase"] },
			{ selector: "accessor", format: ["camelCase"] },
		],
		["class Shape { SIDE = 1; Area() {} get size() { return 1; } }", "interface Point { the_x: number; Move(): void; }", "const fooBar = 1;"],
		[
			["class Shape { side = 1; }", "doesNotMatchFormat"],
			["interface Point { theX: number; }", "doesNotMatchFormat"],
		],
	);
});

describe("selectors", () => {
	const camel = [
		{ selector: "default", format: ["camelCase"] },
		{ selector: "typeLike", format: ["PascalCase"] },
	];
	run(
		"each kind of name is checked",
		camel,
		[
			"function doIt(first, { second, third: renamed, ...others }, [fourth, , fifth = 1], ...rest) {}",
			"const run = function inner(value) {}; const arrow = (item) => item;",
			"declare function declared(arg: number): void;",
			"class Box<TItem> { constructor(private readonly itemCount: number, plain: number) {} get size() { return 1; } set size(value) {} accessor depth = 1; method() {} arrow = () => 1; fn = function () {}; }",
			"const shape = { area() {}, perimeter: () => 1, side: 1, get edge() { return 1; } };",
			"interface Shape { area(): number; perimeter: () => number; readonly side: number; }",
			"type Pair<TLeft> = [TLeft]; enum Colour { redLike = 1 }",
			'import defaultThing from "a"; import * as everything from "b"; import { default as renamedDefault, Named } from "c";',
			"const { [computed]: value } = obj; const handlers = { [key]: 1 };",
		],
		[
			["function DoIt() {}", "doesNotMatchFormat"],
			["function doIt(BadParam) {}", "doesNotMatchFormat"],
			["class Box { constructor(private readonly Count: number) {} }", "doesNotMatchFormat"],
			["class Box { get Size() { return 1; } }", "doesNotMatchFormat"],
			["class Box { accessor Depth = 1; }", "doesNotMatchFormat"],
			["const shape = { Area() {} };", "doesNotMatchFormat"],
			["interface Shape { Area(): number; }", "doesNotMatchFormat"],
			["class box {}", "doesNotMatchFormat"],
			["const Box = class box {};", "doesNotMatchFormat", "doesNotMatchFormat"],
			["interface shape {}", "doesNotMatchFormat"],
			["type pair = [];", "doesNotMatchFormat"],
			["enum colour {}", "doesNotMatchFormat"],
			["type Pair<left> = [left];", "doesNotMatchFormat"],
			['import Thing from "a";', "doesNotMatchFormat"],
		],
	);
});
