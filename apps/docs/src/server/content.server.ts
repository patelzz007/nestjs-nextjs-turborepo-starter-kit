import { extractEndpointAccess, type ControllerSource } from "@workspace/docs-renderer/api-reference/endpoint-access";
import { buildEndpointIndex, type EndpointRow } from "@workspace/docs-renderer/api-reference/endpoint-index";
import { OpenApiDocumentSchema } from "@workspace/docs-renderer/api-reference/openapi";
import { createMarkdownRenderer } from "@workspace/docs-renderer/pipeline";

import rawBlogMeta from "../../../../docs/blog/meta.json";
import rawDocsMeta from "../../../../docs/meta.json";
import { imageRouteParam } from "../lib/assets";
import { BlogMetaSchema } from "../lib/blog";
import { createContentStore, type ContentFiles, type ContentStore } from "../lib/content";
import { DocsMetaSchema } from "../lib/navigation";
import { GITHUB_BRANCH, GITHUB_URL } from "../lib/site";

/**
 * The site's content, server-only (the `.server.ts` suffix keeps it out of the browser bundle). The
 * repo-root `docs/` and `docs/blog/` folders are the single source of truth; Vite's glob reads them at build
 * time, so a change to any guide rebuilds the pages that show it, and the dev server reloads on edit.
 */
// The exclusions must be here, not only in a later filter: anything the glob matches is compiled into the
// server bundle, and `docs/history/` holds the security audit, which is never published.
const DOCS_FILES: Readonly<Record<string, string>> = import.meta.glob<string>(["../../../../docs/**/*.md", "!../../../../docs/blog/**", "!../../../../docs/history/**"], {
	query: "?raw",
	import: "default",
	eager: true,
});
const BLOG_FILES: Readonly<Record<string, string>> = import.meta.glob<string>("../../../../docs/blog/**/*.md", { query: "?raw", import: "default", eager: true });
/** `docs/images/` is served at `/images/…`, so guides use paths that also work on GitHub. */
const IMAGE_FILES: Readonly<Record<string, string>> = import.meta.glob<string>("../../../../docs/images/**/*.{png,jpg,jpeg,gif,webp,avif,svg}", {
	query: "?inline",
	import: "default",
	eager: true,
});
const OPENAPI_FILES: Readonly<Record<string, string>> = import.meta.glob<string>("../../../../docs/generated/openapi.json", { query: "?raw", import: "default", eager: true });
const CONTROLLER_FILES: Readonly<Record<string, string>> = import.meta.glob<string>("../../../api/src/**/*.controller.ts", { query: "?raw", import: "default", eager: true });
const RATE_LIMIT_POLICY_FILES: Readonly<Record<string, string>> = import.meta.glob<string>(
	"../../../api/src/platform/presentation/http/security/throttling/rate-limit-policy.ts",
	{
		query: "?raw",
		import: "default",
		eager: true,
	},
);

/** Relative links resolve by path arithmetic only, so any root works; this one names no machine. */
const VIRTUAL_REPO_ROOT = "/repo";

/**
 * `files` re-keyed by their path below `marker` (`../../../../docs/x.md` → `x.md`); files outside it are dropped.
 *
 * **How to use:** `relativeTo("/docs/", DOCS_FILES)`.
 * **Where to use:** turning Vite globs into content files.
 * **Design:** pure.
 */
export function relativeTo(marker: string, files: Readonly<Record<string, string>>): ContentFiles {
	return Object.fromEntries(
		Object.entries(files).flatMap(([key, value]): [string, string][] => {
			const index = key.indexOf(marker);
			return index < 0 ? [] : [[key.slice(index + marker.length), value]];
		}),
	);
}

let storePromise: Promise<ContentStore> | undefined;

/**
 * The content store, built once per server process.
 *
 * **How to use:** `const store = await contentStore()`.
 * **Where to use:** server functions and server routes only.
 * **Design:** lazy Singleton per process (the renderer is expensive to start).
 */
export function contentStore(): Promise<ContentStore> {
	storePromise ??= createMarkdownRenderer({ repoRoot: VIRTUAL_REPO_ROOT, githubBlobBase: `${GITHUB_URL}/blob/${GITHUB_BRANCH}` }).then((render) =>
		createContentStore({
			docs: relativeTo("/docs/", DOCS_FILES),
			blog: relativeTo("/blog/", BLOG_FILES),
			docsMeta: DocsMetaSchema.parse(rawDocsMeta),
			blogMeta: BlogMetaSchema.parse(rawBlogMeta),
			render,
			repoRoot: VIRTUAL_REPO_ROOT,
		}),
	);
	return storePromise;
}

/**
 * The data URL of `/images/<path>`, or `null` when there is no such image.
 *
 * **How to use:** `imageDataUrl(params._splat)`.
 * **Where to use:** the images route.
 * **Design:** only files in the glob can be served (no path traversal).
 */
export function imageDataUrl(imagePath: string): string | null {
	const [, dataUrl = null] = Object.entries(IMAGE_FILES).find(([key]) => imageRouteParam(key) === imagePath) ?? [];
	return dataUrl;
}

/**
 * The one file a glob was meant to match; a missing or extra one is a build setup error.
 *
 * **How to use:** `onlyFile(OPENAPI_FILES, "OpenAPI export")`.
 * **Where to use:** single-file globs.
 * **Design:** fail fast at build time.
 */
export function onlyFile(files: Readonly<Record<string, string>>, what: string): string {
	const [content, ...others] = Object.values(files);
	if (content === undefined || others.length > 0) {
		throw new Error(`Expected exactly one ${what}.`);
	}
	return content;
}

let endpoints: readonly EndpointRow[] | undefined;

/**
 * Every API operation for the endpoint explorer, from the OpenAPI export and the controllers' decorators.
 *
 * **How to use:** `endpointIndex()`.
 * **Where to use:** the `/endpoints.json` route.
 * **Design:** computed once (memoised); the access rules come from the code itself, so docs never drift.
 */
export function endpointIndex(): readonly EndpointRow[] {
	if (endpoints === undefined) {
		const document = OpenApiDocumentSchema.parse(JSON.parse(onlyFile(OPENAPI_FILES, "OpenAPI export (docs/generated/openapi.json)")));
		const controllers = Object.entries(relativeTo("/api/src/", CONTROLLER_FILES))
			.sort(([left], [right]) => left.localeCompare(right))
			.map(([file, source]): ControllerSource => ({ path: `apps/api/src/${file}`, source }));
		endpoints = buildEndpointIndex(document, extractEndpointAccess(controllers, onlyFile(RATE_LIMIT_POLICY_FILES, "rate-limit policy file")));
	}
	return endpoints;
}
