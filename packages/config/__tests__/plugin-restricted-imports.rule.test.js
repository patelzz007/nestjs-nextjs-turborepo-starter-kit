// `workspace/restricted-imports`, run in this process by oxlint's own RuleTester: the option shapes the binary-driven
// test does not reach (no options, a path with no message, a case-sensitive pattern, string-named specifiers).
import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import restrictedImports from "../oxlint/plugin/restricted-imports.js";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } } });

tester.run("restricted-imports", restrictedImports, {
	valid: [
		{ name: "no options restrict nothing", code: 'import lodash from "lodash";\nexport * from "lodash";' },
		{ name: "a local export has no source to check", options: [{ paths: [{ name: "lodash" }] }], code: "const a = 1;\nexport { a };" },
		{
			name: "a side-effect import of a module whose named imports are restricted",
			options: [{ paths: [{ name: "lodash", importNames: ["merge"] }] }],
			code: 'import "lodash";',
		},
		{
			name: "a case-sensitive pattern does not match other casing",
			options: [{ patterns: [{ regex: "^Internal/", caseSensitive: true }] }],
			code: 'import x from "internal/x";',
		},
	],
	invalid: [
		{
			name: "a restricted path without a message",
			options: [{ paths: [{ name: "lodash" }] }],
			code: 'import lodash from "lodash";',
			errors: [{ messageId: "path", data: { source: "lodash", message: "" } }],
		},
		{
			name: "a restricted name imported by a string name, and re-exported",
			options: [{ paths: [{ name: "lodash", importNames: ["merge"], message: "Use spread." }] }],
			code: 'import { "merge" as deepMerge } from "lodash";\nexport { merge } from "lodash";\nexport * from "lodash";',
			errors: [{ messageId: "importName" }, { messageId: "importName" }, { messageId: "everything" }],
		},
		{
			name: "a pattern without a message, matched regardless of case unless asked",
			options: [{ patterns: [{ regex: "^internal/" }] }],
			code: 'import x from "Internal/x";',
			errors: [{ messageId: "pattern", data: { source: "Internal/x", message: "" } }],
		},
	],
});
