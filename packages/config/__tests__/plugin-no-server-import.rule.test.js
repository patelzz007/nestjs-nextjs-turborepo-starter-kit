// `workspace/no-server-import-in-client-component`, run in this process by oxlint's own RuleTester.
import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import noServerImportInClientComponent from "../oxlint/plugin/no-server-import-in-client-component.js";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { sourceType: "module", parserOptions: { lang: "tsx" } } });
const CLIENT = '"use client";\n';

tester.run("no-server-import-in-client-component", noServerImportInClientComponent, {
	valid: [
		{ name: "a server component may import server code", code: 'import { env } from "@/lib/env/env.server";' },
		{
			name: "a file whose first statement is not a directive is not a client component",
			code: 'import x from "y";\n"use client";\nimport { env } from "@/lib/env/env.server";',
		},
		{
			name: "type-only imports and exports are erased",
			code: `${CLIENT}import type { Env } from "@/lib/env/env.server";\nimport { type Session } from "@/lib/auth/server";\nexport type { Env } from "@/lib/env/env.server";\nexport type * from "@/lib/auth-server";`,
		},
		{
			name: "client-safe modules",
			code: `${CLIENT}import { env } from "@/lib/env/env.client";\nimport "./styles.css";\nexport { x } from "./x";\nexport const y = 1;\nconst z = import(name);`,
		},
		{ name: "patterns given as options replace the defaults", options: [{ patterns: ["^secret$"] }], code: `${CLIENT}import { cookies } from "next/headers";` },
		{ name: "an empty file has no directive", code: "" },
	],
	invalid: [
		{ name: '"use client" anywhere in the directive prologue counts', code: '"use strict";\n"use client";\nimport { cookies } from "next/headers";', errors: 1 },
		{
			name: "a value import of a server module",
			code: `${CLIENT}import { cookies } from "next/headers";`,
			errors: [{ messageId: "serverImport", data: { source: "next/headers" } }],
		},
		{ name: "a side-effect import of server-only", code: `${CLIENT}import "server-only";`, errors: [{ messageId: "serverImport" }] },
		{ name: "a re-export and an export-all", code: `${CLIENT}export { session } from "@/lib/auth/server";\nexport * from "@/lib/api/server-api";`, errors: 2 },
		{ name: "a dynamic import with a literal specifier", code: `${CLIENT}const load = () => import("@/lib/api/server-request");`, errors: [{ messageId: "serverImport" }] },
		{
			name: "a pattern given as an option",
			options: [{ patterns: ["^secret$"] }],
			code: `${CLIENT}import key from "secret";`,
			errors: [{ messageId: "serverImport", data: { source: "secret" } }],
		},
	],
});
