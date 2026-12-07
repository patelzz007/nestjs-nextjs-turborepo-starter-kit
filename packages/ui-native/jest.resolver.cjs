// The kit's twin of apps/mobile/jest.resolver.cjs: workspace packages load
// from their TypeScript source (the `development` export, as Metro does), and
// Lucide's ES-module React Native build is swapped for the same release's
// CommonJS build, which Jest runs without transpiling node_modules.

/** The export condition that points a workspace package at its TypeScript source. */
const WORKSPACE_SOURCE_CONDITION = "development";

/**
 * The scopes of this repository's own packages: the private workspace packages and the public kit packages — the
 * same list as apps/mobile/jest.resolver.cjs and metro.config.js, so a test never loads a kit's (possibly stale,
 * possibly missing) `dist/` build while the app bundle loads its source.
 */
const WORKSPACE_SCOPES = ["@workspace/", "@kit/"];

/** Whether `request` names one of this repository's own packages. */
function isWorkspacePackage(request) {
	return WORKSPACE_SCOPES.some((scope) => request.startsWith(scope));
}

const { createNativeRuntimeOptions } = require("./jest/native-runtime-resolver.cjs");

/** Reanimated and Worklets run their JavaScript build under Jest (see native-runtime-resolver.cjs). */
const nativeRuntimeOptions = createNativeRuntimeOptions(__dirname);

/** Packages whose React Native build is ES modules only; tests load their CommonJS build. */
const COMMONJS_UNDER_TEST_PACKAGES = ["lucide-react-native"];

/** The export conditions that select an ES module build. */
const ES_MODULE_CONDITIONS = new Set(["react-native", "import", "browser"]);

function isCommonJsUnderTest(request) {
	return COMMONJS_UNDER_TEST_PACKAGES.some((name) => request === name || request.startsWith(`${name}/`));
}

module.exports = (request, jestOptions) => {
	const options = nativeRuntimeOptions(request, jestOptions);
	if (isWorkspacePackage(request)) {
		return options.defaultResolver(request, { ...options, conditions: [...(options.conditions ?? []), WORKSPACE_SOURCE_CONDITION] });
	}
	if (isCommonJsUnderTest(request)) {
		return options.defaultResolver(request, {
			...options,
			conditions: ["require", ...(options.conditions ?? []).filter((condition) => !ES_MODULE_CONDITIONS.has(condition))],
		});
	}
	return options.defaultResolver(request, options);
};
