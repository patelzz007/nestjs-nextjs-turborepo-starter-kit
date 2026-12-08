import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

import { z } from "zod";

import { composeConfigs } from "./compose.js";
import { WORKSPACE_PLUGIN } from "./js-plugins.js";

/**
 * Test support for "lint canaries": lint code snippets as if they lived at given
 * paths of a workspace, under that workspace's REAL composed oxlint config, and
 * report which rules fired. A config change that silently drops a boundary fails
 * the canary (rules/13-ci-cd-and-quality-gates.md, "lint canary").
 *
 * The snippets never touch the workspace: the config is written as JSON into a
 * fresh temp directory with each snippet at its relative path (override globs
 * are rooted at the config's directory, so the paths match exactly as they
 * would in the workspace), and the real `oxlint` binary lints them there.
 * Type-aware rules are off — a canary checks syntax-level rules and needs no
 * TypeScript program.
 */

/** The oxlint CLI (its `exports` do not expose `bin/`, so it is located through its package.json). */
const OXLINT_BIN = path.join(path.dirname(createRequire(import.meta.url).resolve("oxlint/package.json")), "bin", "oxlint");

const LintReportSchema = z.object({
	// A syntax error comes from the parser, not a rule, so its diagnostic has no `code`.
	diagnostics: z.array(z.object({ code: z.string().optional(), filename: z.string(), message: z.string() }).loose()),
});

/** An oxlint run that produced a report: exit 0 (clean) or 1 (it reported errors), with JSON on stdout. */
const CompletedRunSchema = z.object({ status: z.union([z.literal(0), z.literal(1)]), stdout: z.string().min(1) }).loose();

/** What a canary reports for a snippet oxlint could not parse. */
export const PARSE_ERROR_RULE_ID = "parse-error";

/** `workspace(restricted-imports)` → `workspace/restricted-imports`; `eslint(no-console)` → `no-console`. */
const DIAGNOSTIC_CODE = /^(?<plugin>[\w-]+)\((?<rule>[\w-]+)\)$/u;

/** @param {string | undefined} code */
function ruleId(code) {
	if (code === undefined) {
		return PARSE_ERROR_RULE_ID;
	}
	// A code in any other shape stays as it is: `replace` leaves a string the pattern does not match untouched.
	return code.replace(DIAGNOSTIC_CODE, (_whole, plugin, rule) => (plugin === "eslint" ? rule : `${plugin}/${rule}`));
}

/**
 * Lints each snippet as if it were the workspace file at its key.
 *
 * @param {import("oxlint").OxlintConfig} config the workspace's composed config (its `oxlint.config.ts` default export)
 * @param {Readonly<Record<string, string>>} files relative path → source code
 * @returns {Record<string, { ruleId: string, message: string }[]>} relative path → what was reported for it (in report order)
 */
export function lintAsIf(config, files) {
	// The real path: oxlint matches `excludeFiles` against canonical paths, and macOS's
	// temp directory sits behind a symlink (/var → /private/var).
	const directory = realpathSync(mkdtempSync(path.join(tmpdir(), "oxlint-canary-")));
	try {
		// eslint-plugin-turbo looks for the enclosing package; give the snippets one.
		writeFileSync(path.join(directory, "package.json"), JSON.stringify({ name: "oxlint-canary", private: true }));
		const configPath = path.join(directory, ".oxlintrc.json");
		writeFileSync(configPath, JSON.stringify({ ...config, options: { ...config.options, typeAware: false } }));
		for (const [relativePath, code] of Object.entries(files)) {
			const filePath = path.join(directory, relativePath);
			mkdirSync(path.dirname(filePath), { recursive: true });
			writeFileSync(filePath, code);
		}
		const output = runOxlint(directory, configPath, Object.keys(files));
		const report = LintReportSchema.parse(JSON.parse(output));
		/** @type {Record<string, { ruleId: string, message: string }[]>} */
		const result = Object.fromEntries(Object.keys(files).map((relativePath) => [relativePath, []]));
		for (const diagnostic of report.diagnostics) {
			const relativePath = path.relative(directory, path.resolve(directory, diagnostic.filename));
			(result[relativePath] ??= []).push({ ruleId: ruleId(diagnostic.code), message: diagnostic.message });
		}
		return result;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

/**
 * Lints one snippet; see `lintAsIf`.
 *
 * @param {import("oxlint").OxlintConfig} config
 * @param {string} code
 * @param {string} relativePath
 * @returns {string[]}
 */
export function ruleIdsFor(config, code, relativePath) {
	// One file linted, so the report's only entry is this snippet's.
	return Object.values(lintAsIf(config, { [relativePath]: code }))
		.flat()
		.map((report) => report.ruleId);
}

/**
 * A config that runs ONLY what `extra` sets (every category off), so a rule or a
 * boundary block is tested in isolation. The workspace plugin is always loaded.
 *
 * @param {import("oxlint").OxlintConfig} extra
 * @returns {import("oxlint").OxlintConfig}
 */
export function isolatedConfig(extra) {
	return composeConfigs(
		{
			plugins: ["eslint", "typescript"],
			jsPlugins: [WORKSPACE_PLUGIN],
			categories: { correctness: "off", suspicious: "off", pedantic: "off", perf: "off", style: "off", restriction: "off", nursery: "off" },
		},
		extra,
	);
}

/**
 * The messages one rule reports for one snippet; see `lintAsIf`.
 *
 * @param {import("oxlint").OxlintConfig} config
 * @param {string} code
 * @param {string} relativePath
 * @param {string} rule the rule id, e.g. `workspace/restricted-imports`
 * @returns {string[]}
 */
export function ruleMessagesFor(config, code, relativePath, rule) {
	return Object.values(lintAsIf(config, { [relativePath]: code }))
		.flat()
		.filter((report) => report.ruleId === rule)
		.map((report) => report.message);
}

/**
 * The only variables the oxlint process inherits: what any Node process needs to start (where programs, the home
 * directory and the temp directory are; Windows' system directory). None of them changes what oxlint reports.
 */
const INHERITED_ENV_KEYS = ["PATH", "HOME", "USERPROFILE", "TMPDIR", "TMP", "TEMP", "SystemRoot", "windir"];

/**
 * The environment a canary runs oxlint in: {@link INHERITED_ENV_KEYS} from `env`, nothing else. A canary checks the
 * lint CONFIG, so nothing ambient may change its report, and the report shares stdout with every JS plugin (oxlint has
 * no output-file option). Inheriting everything broke CI: GitHub's "re-run with debug logging" sets `RUNNER_DEBUG`,
 * eslint-plugin-turbo then `console.log`s its debug lines onto stdout ahead of the JSON, and every canary failed to
 * parse the report. The same holds for `DEBUG`, `NODE_OPTIONS` (preloaded code) and `NODE_V8_COVERAGE`.
 *
 * @param {NodeJS.ProcessEnv} env the environment to take the inherited variables from
 * @returns {Record<string, string>}
 */
export function oxlintEnvironment(env) {
	return Object.fromEntries(INHERITED_ENV_KEYS.flatMap((key) => (env[key] === undefined ? [] : [[key, env[key]]])));
}

/** oxlint exits 1 when it reports errors; the JSON report on stdout is the result either way. */
function runOxlint(directory, configPath, relativePaths) {
	// One thread: a canary lints a few snippets (a batched run lints ~30 in under 2 s), and every extra thread loads its
	// own copy of the JS plugins (React, Hooks, Compiler, accessibility). At oxlint's default (one per core), Vitest's
	// parallel test files each started a process per core, which oversubscribed the machine whenever several
	// workspaces tested at once (the gate runs them one at a time, `--concurrency=1`; a developer's `turbo` run may not).
	const run = spawnSync(process.execPath, [OXLINT_BIN, "--threads=1", "-c", configPath, "-f", "json", ...relativePaths], {
		cwd: directory,
		encoding: "utf8",
		env: oxlintEnvironment(process.env),
	});
	// 0 (clean) or 1 (errors reported) with a report is a lint result; anything else (a crash, a bad config) throws here.
	return CompletedRunSchema.parse(run).stdout;
}
