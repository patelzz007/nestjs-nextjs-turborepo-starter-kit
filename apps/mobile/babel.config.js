// Babel for the Expo app: Expo's preset, exactly as Expo uses without a config
// file — plus, under Jest only, the dynamic-import transform. Metro bundles
// `import()` itself; Jest runs CommonJS and needs `import()` rewritten to a
// `require` (the dev-only demo-account list is loaded that way, ADR 042).
//
// `marked` keeps its named capture groups native under Jest too, as Metro's Hermes build
// does (babel/keep-native-named-groups.cjs): it splices regex sources together, which
// the named-group transform of a non-Hermes compile breaks.

//
// Jest also compiles the files no test loads, only to count them for coverage, and asks for ES
// modules then (it never runs them): Expo's preset keeps `import`/`export`, and the dynamic-import
// transform, which needs a modules transform beside it, refuses the file. It is added only when the
// caller compiles to CommonJS.

/** @type {import("@babel/core").ConfigFunction} */
module.exports = function babelConfig(api) {
	api.cache.using(() => process.env.NODE_ENV);
	const keepsModules = api.caller((caller) => caller?.supportsStaticESM === true);
	return {
		presets: ["babel-preset-expo"],
		plugins: ["./babel/keep-native-named-groups.cjs"],
		env: {
			test: {
				plugins: keepsModules ? [] : ["@babel/plugin-transform-dynamic-import"],
			},
		},
	};
};
