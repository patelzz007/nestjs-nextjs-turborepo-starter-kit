// Metro for the mobile app (docs/technical/mobile/mobile-app.md §9.2, §14.3).
//
// `expo/metro-config` already understands the pnpm workspace (it watches the
// workspace root and follows the symlinks), so there is no `watchFolders` /
// `extraNodeModules` here. Two resolution rules are added, both scoped:
//
// 1. Singletons. `react`, `react-native` and `@tanstack/react-query` must be ONE
//    instance in the bundle. A workspace package such as `@workspace/api-client`
//    keeps its own devDependency copies (the web's React 19.3) in its
//    node_modules, so its `import "react"` would otherwise load a second React
//    (invalid hook calls) and a second TanStack Query (no QueryClient in its
//    context). These imports always resolve from this app, whose versions are
//    the ones Expo SDK 58 pins.
// 2. `@workspace/*` and `@kit/*` packages resolve through their `development` export
//    (TypeScript source), like the Next apps and `tsc` do, so no stale `dist/`
//    is ever bundled and edits to the shared packages reload live.
//
// 3. `inlineRequires` (rules/19, T44): a module is evaluated when it is first
//    used instead of when the file importing it loads, so cold start only runs
//    the code the first screen needs. Module side effects therefore must not be
//    relied on for ordering: every app module is side-effect free on import
//    (state lives in providers and hooks, set up from `app/_layout.tsx`).
//
// `withUniwindConfig` is the OUTERMOST wrapper (Uniwind requirement, ADR 032):
// it wraps our resolver and installs its own CSS transformer.

const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { withUniwindConfig } = require("uniwind/metro");

const config = getDefaultConfig(__dirname);

/** Packages that must exist once in the bundle; resolved from this app. */
const SINGLETON_PACKAGES = [
	"react",
	"react-native",
	"@tanstack/react-query",
	// Imported by the UI kit (packages/ui-native) too: native modules and runtime
	// state (Uniwind's theme, Reanimated's worklets) must be this app's one copy.
	"uniwind",
	"react-native-reanimated",
	"react-native-worklets",
	"react-native-svg",
	"react-native-safe-area-context",
	"react-native-keyboard-controller",
	"lucide-react-native",
	"expo-haptics",
	"expo-image",
];

/** Where a singleton import is resolved from: this app's own package.json. */
const APP_ORIGIN = path.join(__dirname, "package.json");

/** The export condition that points a workspace package at its TypeScript source. */
const WORKSPACE_SOURCE_CONDITION = "development";

/** The scopes of this repository's own packages: the private workspace packages and the public kit packages. */
const WORKSPACE_SCOPES = ["@workspace/", "@kit/"];

function isSingleton(moduleName) {
	return SINGLETON_PACKAGES.some((name) => moduleName === name || moduleName.startsWith(`${name}/`));
}

config.resolver.resolveRequest = (context, moduleName, platform) => {
	if (isSingleton(moduleName)) {
		return context.resolveRequest({ ...context, originModulePath: APP_ORIGIN }, moduleName, platform);
	}
	if (WORKSPACE_SCOPES.some((scope) => moduleName.startsWith(scope))) {
		const conditionNames = [...context.unstable_conditionNames, WORKSPACE_SOURCE_CONDITION];
		return context.resolveRequest({ ...context, unstable_conditionNames: conditionNames }, moduleName, platform);
	}
	return context.resolveRequest(context, moduleName, platform);
};

config.transformer.getTransformOptions = async () => ({
	transform: { experimentalImportSupport: false, inlineRequires: true },
});

module.exports = withUniwindConfig(config, {
	cssEntryFile: "./global.css",
	dtsFile: "./uniwind-types.d.ts",
	// The themes beyond light and dark (packages/tokens THEME_NAMES): mobile.css declares an `@variant` for each.
	extraThemes: ["nord", "current-dark", "harbour", "mocha"],
});
