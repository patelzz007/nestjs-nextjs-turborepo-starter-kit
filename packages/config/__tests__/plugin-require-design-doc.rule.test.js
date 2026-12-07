// `workspace/require-design-doc`, run in this process by oxlint's own RuleTester: which declarations need a block,
// where the block is looked for (before `export`, before decorators), and which markers each kind needs.
import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import requireDesignDoc from "../oxlint/plugin/require-design-doc.js";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } } });

const FULL = "/**\n * Does it.\n *\n * **How to use:** call it.\n * **Where to use:** anywhere.\n * **Design:** SRP.\n */\n";
const DESIGN_ONLY = "/**\n * Does it.\n *\n * **Design:** SRP.\n */\n";

tester.run("require-design-doc", requireDesignDoc, {
	valid: [
		{ code: `${FULL}export function run(): void {}` },
		{ code: `${DESIGN_ONLY}function helper(): void {}` },
		{ code: `${FULL}export const run = (): void => {};` },
		{ code: `${DESIGN_ONLY}const helper = (): void => {};` },
		{ code: `${FULL}export class Box {\n${FULL}public open(): void {}\n${DESIGN_ONLY}private _seal(): void {}\n${FULL}public constructor() {}\n}` },
		{ code: `${DESIGN_ONLY}class Internal {\n${DESIGN_ONLY}public open(): void {}\n}` },
		{ code: `${FULL}export class Decorated {\n${FULL}@Get()\npublic list(): void {}\n}` },
		// A decorated class: the decorator may come before `export` (NestJS style) or after it.
		{ code: `${FULL}@Injectable()\nexport class Service {}` },
		{ code: `${FULL}@Injectable()\n@Global()\nexport class Module {}` },
		{ code: `${FULL}export @Injectable() class Service {}` },
		{ code: `${DESIGN_ONLY}@Injectable()\nclass Internal {}` },
		// Not checked: overloads, callbacks, object-literal methods, nested functions, non-function values.
		{ code: `${FULL}export function pick(a: string): string;\n${FULL}export function pick(a: string): string { return a; }` },
		{ code: `${DESIGN_ONLY}function outer(): void {\n\tfunction inner(): void {}\n\t[1].map((n) => n);\n\tconst nested = (): void => {};\n}` },
		{ code: "export const options = { run(): void {} };\nexport const LIMIT = 3;" },
		{
			code: `${DESIGN_ONLY}class Picker {\npublic pick(a: string): string;\npublic pick(a: number): number;\n${DESIGN_ONLY}public pick(a: string | number): string | number { return a; }\n}`,
		},
		// Custom markers.
		{ code: "/** Does it. SOLID: SRP. */\nfunction helper(): void {}", options: [{ every: ["SOLID:"], exported: [] }] },
	],
	invalid: [
		{ code: "export function run(): void {}", errors: [{ messageId: "missingBlock" }] },
		{ code: "// a line comment is not a block\nfunction helper(): void {}", errors: [{ messageId: "missingBlock" }] },
		{ code: "/* not a doc block */\nfunction helper(): void {}", errors: [{ messageId: "missingBlock" }] },
		{ code: "/** Does it. */\nfunction helper(): void {}", errors: [{ messageId: "missingMarker", data: { what: "function helper", marker: "**Design:**" } }] },
		{
			code: `${DESIGN_ONLY}export function run(): void {}`,
			errors: [
				{ messageId: "missingMarker", data: { what: "function run", marker: "**How to use:**" } },
				{ messageId: "missingMarker", data: { what: "function run", marker: "**Where to use:**" } },
			],
		},
		{ code: "export const run = (): void => {};", errors: [{ messageId: "missingBlock" }] },
		{ code: "const helper = function (): void {};", errors: [{ messageId: "missingBlock" }] },
		{
			code: `${FULL}export class Box {\npublic open(): void {}\n}`,
			errors: [{ messageId: "missingBlock", data: { what: "method Box.open", markers: "**Design:**, **How to use:**, **Where to use:**" } }],
		},
		{ code: `${FULL}export class Box {\npublic constructor() {}\n}`, errors: [{ messageId: "missingBlock" }] },
		{
			code: `${FULL}export class Box {\npublic get size(): number { return 1; }\n}`,
			errors: [{ messageId: "missingBlock", data: { what: "getter Box.size", markers: "**Design:**, **How to use:**, **Where to use:**" } }],
		},
		{ code: `${FULL}export class Box {\nprivate _seal(): void {}\n}`, errors: [{ messageId: "missingBlock", data: { what: "method Box._seal", markers: "**Design:**" } }] },
		{ code: `${FULL}export class Box {\n#hidden(): void {}\n}`, errors: [{ messageId: "missingBlock", data: { what: "method Box.#hidden", markers: "**Design:**" } }] },
		{
			code: "class Keys {\n[KEY](): void {}\n}",
			errors: [{ messageId: "missingBlock" }, { messageId: "missingBlock", data: { what: "method Keys.[KEY]", markers: "**Design:**" } }],
		},
		{
			code: "class Keys {\n[a + b](): void {}\n}",
			errors: [{ messageId: "missingBlock" }, { messageId: "missingBlock", data: { what: "method Keys.[(expression)]", markers: "**Design:**" } }],
		},
		{
			code: "class Shapes {\nset size(value: number) {}\n}",
			errors: [{ messageId: "missingBlock" }, { messageId: "missingBlock", data: { what: "setter Shapes.size", markers: "**Design:**" } }],
		},
		{ code: "class Internal {}", errors: [{ messageId: "missingBlock", data: { what: "class Internal", markers: "**Design:**" } }] },
		{
			code: "@Injectable()\nexport class Service {}",
			errors: [{ messageId: "missingBlock", data: { what: "class Service", markers: "**Design:**, **How to use:**, **Where to use:**" } }],
		},
		{
			// A block between the decorator and `export` is not the class's: the decorator belongs to the declaration.
			code: `@Injectable()\n${FULL}export class Service {}`,
			errors: [{ messageId: "missingBlock", data: { what: "class Service", markers: "**Design:**, **How to use:**, **Where to use:**" } }],
		},
		{
			code: `${DESIGN_ONLY}@Injectable()\nexport class Service {}`,
			errors: [
				{ messageId: "missingMarker", data: { what: "class Service", marker: "**How to use:**" } },
				{ messageId: "missingMarker", data: { what: "class Service", marker: "**Where to use:**" } },
			],
		},
		{
			code: "export default function (): void {}",
			errors: [{ messageId: "missingBlock", data: { what: "function (default)", markers: "**Design:**, **How to use:**, **Where to use:**" } }],
		},
		{
			code: "export default class {}",
			errors: [{ messageId: "missingBlock", data: { what: "class (default)", markers: "**Design:**, **How to use:**, **Where to use:**" } }],
		},
		{
			code: "const value = class { public run(): void {} };",
			errors: [{ messageId: "missingBlock", data: { what: "method (anonymous class).run", markers: "**Design:**" } }],
		},
		{
			code: "class Keys {\n['computed'](): void {}\n}",
			errors: [{ messageId: "missingBlock" }, { messageId: "missingBlock", data: { what: "method Keys.[computed]", markers: "**Design:**" } }],
		},
		{
			code: "class Keys {\n'quoted'(): void {}\n}",
			errors: [{ messageId: "missingBlock" }, { messageId: "missingBlock", data: { what: "method Keys.quoted", markers: "**Design:**" } }],
		},
	],
});
