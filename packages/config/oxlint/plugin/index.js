/**
 * The kit's own oxlint JS plugin (`workspace/*` rules).
 *
 * Oxlint runs ESLint-API rules through `jsPlugins`; these are the rules oxlint
 * has no native equivalent for, or (restricted-imports) whose native version
 * would weaken a boundary. Every config built on `@kit/config` loads the plugin
 * as `@kit/config/oxlint/plugin` (through `./js-plugins.js`). Each rule is
 * covered by a RuleTester suite in `__tests__/plugin-*.test.js`.
 */

import namingConvention from "./naming-convention.js";
import noServerImportInClientComponent from "./no-server-import-in-client-component.js";
import requireDesignDoc from "./require-design-doc.js";
import restrictedImports from "./restricted-imports.js";
import restrictedSyntax from "./restricted-syntax.js";
import ssrFalseAllowlist from "./ssr-false-allowlist.js";

const plugin = {
	meta: { name: "workspace" },
	rules: {
		"naming-convention": namingConvention,
		"no-server-import-in-client-component": noServerImportInClientComponent,
		"require-design-doc": requireDesignDoc,
		"restricted-imports": restrictedImports,
		"restricted-syntax": restrictedSyntax,
		"ssr-false-allowlist": ssrFalseAllowlist,
	},
};

export default plugin;
