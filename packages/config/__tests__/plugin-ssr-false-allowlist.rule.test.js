// `workspace/ssr-false-allowlist`, run in this process by oxlint's own RuleTester (not through the binary), so the
// rule's every branch is exercised and measured here.
import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import ssrFalseAllowlist from "../oxlint/plugin/ssr-false-allowlist.js";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { sourceType: "module", parserOptions: { lang: "tsx" } } });
const OPTIONS = [{ widgets: ["MapWidget"] }];
const WRAPPER = "packages/ui/src/map.client-only.tsx";
const PAGE = "apps/web/app/page.tsx";

tester.run("ssr-false-allowlist", ssrFalseAllowlist, {
	valid: [
		{
			name: "an allowlisted wrapper may turn the server render off",
			filename: WRAPPER,
			options: OPTIONS,
			code: 'import dynamic from "next/dynamic";\nconst Map = dynamic(() => import("./map"), { ssr: false });\nexport default function MapWidget() { return null; }',
		},
		{
			name: "a named default import from next/dynamic.js counts too",
			filename: WRAPPER,
			options: OPTIONS,
			code: 'import { default as load } from "next/dynamic.js";\nconst Map = load(() => import("./map"), { ssr: false });\nfunction MapWidget() { return null; }\nexport default MapWidget;',
		},
		{
			name: "ssr: true and no ssr option are fine anywhere",
			filename: PAGE,
			options: OPTIONS,
			code: 'import dynamic from "next/dynamic";\nconst A = dynamic(() => import("./a"), { ssr: true });\nconst B = dynamic(() => import("./b"), { loading: () => null });\nconst C = dynamic(() => import("./c"));\nconst D = dynamic(() => import("./d"), options);',
		},
		{
			name: "computed and string-keyed properties other than ssr are ignored",
			filename: PAGE,
			options: OPTIONS,
			code: 'import dynamic from "next/dynamic";\nconst key = "x";\nconst A = dynamic(() => import("./a"), { [key]: false, "loading": null, ...rest });',
		},
		{
			name: "a call to anything other than next/dynamic is ignored",
			filename: PAGE,
			options: OPTIONS,
			code: 'import { other } from "next/dynamic";\nimport load from "./load";\nconst A = load(() => import("./a"), { ssr: false });\nconst B = other(() => import("./b"), { ssr: false });\nwindow.dynamic(() => 1, { ssr: false });',
		},
		{ name: "no options at all means no allowlist", filename: PAGE, code: 'import dynamic from "next/dynamic";\nconst A = dynamic(() => import("./a"));' },
	],
	invalid: [
		{
			name: "ssr: false outside a wrapper",
			filename: PAGE,
			options: OPTIONS,
			code: 'import dynamic from "next/dynamic";\nconst A = dynamic(() => import("./a"), { ssr: false });',
			errors: [{ messageId: "ssrFalseOutsideWrapper" }],
		},
		{
			name: "a string-keyed ssr is still read",
			filename: PAGE,
			options: OPTIONS,
			code: 'import dynamic from "next/dynamic";\nconst A = dynamic(() => import("./a"), { "ssr": false });',
			errors: [{ messageId: "ssrFalseOutsideWrapper" }],
		},
		{
			name: "ssr written as an expression",
			filename: PAGE,
			options: OPTIONS,
			code: 'import dynamic from "next/dynamic";\nconst A = dynamic(() => import("./a"), { ssr: isServer });',
			errors: [{ messageId: "ssrNotLiteral" }],
		},
		{
			name: "a wrapper without a default export",
			filename: WRAPPER,
			options: OPTIONS,
			code: "export const MapWidget = () => null;",
			errors: [{ messageId: "missingDefaultExport" }],
		},
		{
			name: "a wrapper whose default export is anonymous",
			filename: WRAPPER,
			options: OPTIONS,
			code: "export default () => null;",
			errors: [{ messageId: "anonymousDefaultExport" }],
		},
		{
			name: "a wrapper that is not allowlisted",
			filename: WRAPPER,
			options: OPTIONS,
			code: "export default class ChartWidget {}",
			errors: [{ messageId: "notAllowlisted", data: { name: "ChartWidget" } }],
		},
	],
});
