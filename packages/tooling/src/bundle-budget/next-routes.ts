/**
 * Maps every App Router page of a `next build` (Turbopack, Next 16.3 to 16.5) to the
 * client JavaScript its first load needs (plan §19.6, decision #64).
 *
 * What the build writes into `<app>/.next/` and what this reads:
 *
 * - `build-manifest.json` → `rootMainFiles`: the runtime chunks every App
 *   Router page loads (framework, Turbopack runtime). `polyfillFiles` are
 *   `nomodule` scripts modern browsers skip, so they are not counted.
 * - `app-path-routes-manifest.json`: app path (`/(landing)/page`) → URL
 *   route (`/`). Route groups and `route.js` handlers live here too.
 * - `server/app-paths-manifest.json`: app path → its server entry
 *   (`app/dashboard/page.js`). The page's client reference manifest is
 *   written next to it as `page_client-reference-manifest.js`.
 * - `page_client-reference-manifest.js` is a script that assigns
 *   `globalThis.__RSC_MANIFEST["<app path>"] = {…}`; its `entryJSFiles` lists,
 *   per segment of the route (root layout, nested layouts, loading, error,
 *   not-found, the page), the chunks that segment's client components need.
 *   Up to Next 16.3 the value was one JSON literal; from 16.5 the script
 *   builds it from shared path prefixes and slices of one chunk list, so it
 *   is run (as Next itself loads it), never pattern-matched.
 *
 * A route's first-load JS is the unique union of `rootMainFiles` and every
 * `entryJSFiles` list of its manifest. Paths are relative to `.next/`.
 * (`diagnostics/route-bundle-stats.json`, new in 16.5, gives the same lists
 * but leaves `/_global-error` out, so it is not used.)
 */
import path from "node:path";
import { runInNewContext } from "node:vm";

import { z } from "zod";

const BuildManifestSchema = z.object({ rootMainFiles: z.array(z.string().min(1)) });
const PathMapSchema = z.record(z.string(), z.string());
const ClientReferenceManifestSchema = z.object({ entryJSFiles: z.record(z.string(), z.array(z.string().min(1))) });
/** What a manifest script leaves on its (sandbox) global: nothing, or the manifests it assigned by app path. */
const ManifestGlobalSchema = z.object({ __RSC_MANIFEST: z.record(z.string(), ClientReferenceManifestSchema).optional() });

/** The suffix of an App Router page's app path (route handlers end in `/route`). */
const PAGE_SUFFIX = "/page";
/** The file Next writes beside each page's server entry. */
const CLIENT_MANIFEST_SUFFIX = "_client-reference-manifest.js";
/** A manifest script only builds one object: far longer than this means it is not one. */
const MANIFEST_SCRIPT_TIMEOUT_MS = 1000;

/**
 * The `entryJSFiles` of one `page_client-reference-manifest.js`, checked to
 * belong to `appPath`. The script is this repository's own build output; it
 * runs in an empty context (no `require`, `process` or I/O; no `eval` or
 * WebAssembly; a time limit), and only the `__RSC_MANIFEST` it assigns is read,
 * through a schema.
 */

export function parseClientReferenceManifest(source: string, appPath: string): Record<string, string[]> {
	const sandbox = {};
	runInNewContext(source, sandbox, {
		filename: CLIENT_MANIFEST_SUFFIX,
		timeout: MANIFEST_SCRIPT_TIMEOUT_MS,
		contextCodeGeneration: { strings: false, wasm: false },
	});
	const manifests = ManifestGlobalSchema.parse(sandbox).__RSC_MANIFEST ?? {};
	const manifest = manifests[appPath];
	if (manifest !== undefined) {
		return manifest.entryJSFiles;
	}
	const [other] = Object.keys(manifests);
	if (other === undefined) {
		throw new Error(`no __RSC_MANIFEST assignment found for ${appPath}`);
	}
	throw new Error(`client reference manifest is for ${other}, expected ${appPath}`);
}

export interface BuildReader {
	readText: (file: string) => Promise<string>;
}

/**
 * Every page route of the build → its unique first-load JS chunks (paths
 * relative to `buildDir`), sorted by route.
 * @param buildDir the app's `.next` directory
 */

export async function readNextRouteChunks(buildDir: string, { readText }: BuildReader): Promise<Map<string, string[]>> {
	const readJson = async <TSchema extends z.ZodType>(relative: string, schema: TSchema): Promise<z.output<TSchema>> =>
		schema.parse(JSON.parse(await readText(path.join(buildDir, relative))));
	const { rootMainFiles } = await readJson("build-manifest.json", BuildManifestSchema);
	const routes = await readJson("app-path-routes-manifest.json", PathMapSchema);
	const serverEntries = await readJson(path.join("server", "app-paths-manifest.json"), PathMapSchema);

	const pages = Object.keys(serverEntries)
		.filter((appPath) => appPath.endsWith(PAGE_SUFFIX))
		.sort();
	if (pages.length === 0) {
		throw new Error(`${buildDir} lists no App Router pages — is this a \`next build\` output?`);
	}

	const chunksByRoute = new Map<string, string[]>();
	for (const appPath of pages) {
		const route = routes[appPath];
		const serverEntry = serverEntries[appPath];
		if (route === undefined || serverEntry === undefined) {
			throw new Error(`${appPath} has no URL route in app-path-routes-manifest.json`);
		}
		const manifestFile = path.join(buildDir, "server", serverEntry.replace(/\.js$/, CLIENT_MANIFEST_SUFFIX));
		const entryJSFiles = parseClientReferenceManifest(await readText(manifestFile), appPath);
		const chunks = new Set([...rootMainFiles, ...Object.values(entryJSFiles).flat()]);
		chunksByRoute.set(route, [...chunks].sort());
	}
	return new Map([...chunksByRoute].sort(([left], [right]) => left.localeCompare(right)));
}
