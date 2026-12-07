import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { parseClientReferenceManifest, readNextRouteChunks } from "../next-routes.ts";
import { z } from "zod";

/**
 * Trimmed copies of a real `next build` (Next 16.3.8, Turbopack) of apps/web:
 * the three routing manifests, and two page client reference manifests with
 * `clientModules` emptied (only `entryJSFiles` is read). The client reference
 * manifests are stored as JSON data (`*.fixture.json`) because the formatter
 * would rewrite a `.js` fixture into a shape Next never emits; `renderModule`
 * turns them back into the exact module text `next build` writes.
 */
const BUILD_DIR = path.join(import.meta.dirname, "fixtures", "next-app", "next-build");
const CLIENT_MANIFEST_MODULE = /page_client-reference-manifest\.js$/;

/**
 * The module text Next 16.3 writes for a page's client reference manifest (still read: one JSON literal; the
 * 16.5 shape is covered under parseClientReferenceManifest below)
 * (copied from `.next/server/app/dashboard/page_client-reference-manifest.js`).
 */
function renderModule(appPath: string, manifest: object): string {
	return `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\nglobalThis.__RSC_MANIFEST[${JSON.stringify(appPath)}] = ${JSON.stringify(manifest)};\n\n`;
}

const FixtureSchema = z.object({ appPath: z.string(), manifest: z.looseObject({}) });

const readText = async (file: string): Promise<string> => {
	if (file.endsWith("page_client-reference-manifest.js")) {
		const { appPath, manifest } = FixtureSchema.parse(JSON.parse(await readFile(file.replace(CLIENT_MANIFEST_MODULE, "page_client-reference-manifest.fixture.json"), "utf8")));
		return renderModule(appPath, manifest);
	}
	return readFile(file, "utf8");
};

/** The runtime chunks `build-manifest.json` → `rootMainFiles` lists for every page. */
const ROOT_MAIN_FILES = [
	"static/chunks/10dpz2dw9d6ep.js",
	"static/chunks/25gdr7fnlll34.js",
	"static/chunks/2xuyfjatw610a.js",
	"static/chunks/2x3v43piy_d60.js",
	"static/chunks/turbopack-0fyn0a4eew7pg.js",
];

describe("readNextRouteChunks", () => {
	it("maps each page route (route groups resolved, route handlers skipped) to its chunks", async () => {
		const routes = await readNextRouteChunks(BUILD_DIR, { readText });
		expect([...routes.keys()]).toEqual(["/", "/dashboard"]);
	});

	it("unions rootMainFiles with every segment's entryJSFiles, without duplicates", async () => {
		const routes = await readNextRouteChunks(BUILD_DIR, { readText });
		const dashboard = routes.get("/dashboard") ?? [];
		const source = await readText(path.join(BUILD_DIR, "server", "app", "dashboard", "page_client-reference-manifest.js"));
		const segments = Object.values(parseClientReferenceManifest(source, "/dashboard/page"));
		const expected = [...new Set([...ROOT_MAIN_FILES, ...segments.flat()])].sort();
		expect(dashboard).toEqual(expected);
		expect(new Set(dashboard).size).toBe(dashboard.length);
		expect(dashboard).toEqual(expect.arrayContaining(ROOT_MAIN_FILES));
	});

	it("counts a nested layout's chunks only on the routes under it", async () => {
		const routes = await readNextRouteChunks(BUILD_DIR, { readText });
		// static/chunks/2_ooprfpex5tf.js is first listed by the dashboard layout segment.
		expect(routes.get("/dashboard")).toContain("static/chunks/2_ooprfpex5tf.js");
		expect(routes.get("/")).not.toContain("static/chunks/2_ooprfpex5tf.js");
	});

	it("does not count the nomodule polyfill files", async () => {
		const routes = await readNextRouteChunks(BUILD_DIR, { readText });
		for (const chunks of routes.values()) {
			expect(chunks).not.toContain("static/chunks/0cz1d0mv5g_q7.js");
		}
	});

	it("fails when a page has no client reference manifest", async () => {
		const missing = (file: string): Promise<string> =>
			file.endsWith(path.join("dashboard", "page_client-reference-manifest.js")) ? Promise.reject(new Error(`ENOENT: ${file}`)) : readText(file);
		await expect(readNextRouteChunks(BUILD_DIR, { readText: missing })).rejects.toThrow(/ENOENT/);
	});

	it("fails when a page has no URL route", async () => {
		const withoutRoutes = (file: string): Promise<string> => (file.endsWith("app-path-routes-manifest.json") ? Promise.resolve("{}") : readText(file));
		await expect(readNextRouteChunks(BUILD_DIR, { readText: withoutRoutes })).rejects.toThrow(/has no URL route/);
	});

	it("fails on a build that lists no pages", async () => {
		const noPages = (file: string): Promise<string> =>
			file.endsWith("app-paths-manifest.json") ? Promise.resolve('{ "/favicon.ico/route": "app/favicon.ico/route.js" }') : readText(file);
		await expect(readNextRouteChunks(BUILD_DIR, { readText: noPages })).rejects.toThrow(/lists no App Router pages/);
	});
});

describe("parseClientReferenceManifest", () => {
	const manifest = renderModule;

	it("reads entryJSFiles of the matching app path", () => {
		const entryJSFiles = { "[project]/apps/web/app/layout": ["static/chunks/a.js"] };
		expect(parseClientReferenceManifest(manifest("/(landing)/page", { entryJSFiles }), "/(landing)/page")).toEqual(entryJSFiles);
	});

	it("rejects a manifest written for another page", () => {
		expect(() => parseClientReferenceManifest(manifest("/hello/page", { entryJSFiles: {} }), "/dashboard/page")).toThrow(/is for \/hello\/page, expected \/dashboard\/page/);
	});

	it("reads the Next 16.5 shape: entries built from path prefixes and slices of one shared chunk list", () => {
		// Trimmed from .next/server/app/(landing)/page_client-reference-manifest.js of a Next 16.5.0 build of apps/web.
		const source = [
			"(() => {",
			'const p0 = "/_next/static/chunks/", p2 = "static/chunks/";',
			'const s = [p0+"a.js",p2+"layout.js",p2+"page.js",p2+"extra.js"];',
			"const r = (...a) => { const parts = []; for (let i = 0; i < a.length; i += 2) parts.push(s.slice(a[i], a[i] + a[i + 1])); return parts.length === 1 ? parts[0] : [].concat(...parts); };",
			'const m = {"moduleLoading":{"prefix":""},"clientModules":{},"entryJSFiles":{"[project]/apps/web/app/layout":r(1,1),"[project]/apps/web/app/(landing)/page":r(1,1,2,2)}};',
			'(globalThis.__RSC_MANIFEST ??= {})["/(landing)/page"] = m;',
			"})();",
		].join("\n");
		expect(parseClientReferenceManifest(source, "/(landing)/page")).toEqual({
			"[project]/apps/web/app/layout": ["static/chunks/layout.js"],
			"[project]/apps/web/app/(landing)/page": ["static/chunks/layout.js", "static/chunks/page.js", "static/chunks/extra.js"],
		});
	});

	it("rejects a script without the manifest assignment", () => {
		expect(() => parseClientReferenceManifest("const unrelated = {};\n", "/dashboard/page")).toThrow(/no __RSC_MANIFEST assignment/);
	});

	it("runs the script with nothing of Node's in reach", () => {
		expect(() => parseClientReferenceManifest('require("node:fs");\n', "/dashboard/page")).toThrow(/require is not defined/);
		expect(() => parseClientReferenceManifest('globalThis.__RSC_MANIFEST = { "/p": eval("({ entryJSFiles: {} })") };\n', "/p")).toThrow(
			/Code generation from strings disallowed/,
		);
	});

	it("stops a script that does not finish", () => {
		expect(() => parseClientReferenceManifest("for (;;) {}\n", "/dashboard/page")).toThrow(/timed out/);
	});

	it("rejects a manifest whose entryJSFiles has the wrong shape", () => {
		expect(() => parseClientReferenceManifest(manifest("/hello/page", { entryJSFiles: { layout: "a.js" } }), "/hello/page")).toThrow();
	});
});
