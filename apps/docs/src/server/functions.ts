import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { staticFunctionMiddleware } from "@tanstack/start-static-server-functions";
import { z } from "zod";

import { rememberArticleBody } from "../lib/article-body";
import { splitBody, type GuideMeta, type LearningCenter, type PostMeta, type PostSummary } from "../lib/content";
import { sidebarSections, type SidebarSection } from "../lib/navigation";

/**
 * The pages' data, as server functions. `staticFunctionMiddleware` writes each call's result to a JSON
 * file while the site pre-renders, and the browser reads that file on client-side navigation, so a
 * pre-rendered page never needs a live server for its data. The content module is imported inside each
 * handler, which keeps the Markdown, the renderer and Shiki out of the browser bundle. An article's body
 * is not part of the returned data (src/lib/article-body.ts): it is remembered for the page being rendered.
 */

/** A content id: a path below `docs/` or `docs/blog/` without `.md` (it keeps its case, `README`). */
const ContentIdSchema = z.object({ id: z.string().min(1).max(300) }).strict();

/**
 * Narrows to the page, or answers with the router's 404: `notFound({ throw: true })` throws TanStack's own
 * not-found signal, which the server function carries to the route, so an unknown path renders the 404 page
 * with a 404 status.
 *
 * **How to use:** `assertFound(page)`; afterwards `page` is non-null.
 * **Where to use:** the page loaders.
 * **Design:** a TypeScript assertion function (narrowing without casts).
 */
export function assertFound<TPage>(page: TPage | null): asserts page is TPage {
	if (page === null) {
		notFound({ throw: true });
	}
}

/**
 * The guide tree every page carries. The handlers are named so they can be tested without the server-function
 * transport.
 *
 * **How to use:** `fetchNav()` (the server function wrapping it).
 * **Where to use:** the root route's loader.
 * **Design:** the server module is imported lazily, so it never reaches the client bundle.
 */
export async function loadNav(): Promise<readonly SidebarSection[]> {
	const { contentStore } = await import("./content.server");
	return sidebarSections((await contentStore()).navSections());
}

/**
 * The learning center's data.
 *
 * **How to use:** `fetchLearningCenter()`.
 * **Where to use:** the `/` and `/docs` loaders.
 * **Design:** lazy server import, as above.
 */
export async function loadLearningCenter(): Promise<LearningCenter> {
	const { contentStore } = await import("./content.server");
	return (await contentStore()).learningCenter();
}

/**
 * One guide's page data (its body is kept aside for the render, not sent as data); 404 when unknown.
 *
 * **How to use:** `fetchGuide({ data: { id } })`.
 * **Where to use:** the guide route's loader.
 * **Design:** validated input (`ContentIdSchema`); body split off for performance.
 */
export async function loadGuide({ data }: { readonly data: z.output<typeof ContentIdSchema> }): Promise<GuideMeta> {
	const { contentStore } = await import("./content.server");
	const page = await (await contentStore()).guide(data.id);
	assertFound(page);
	const { html, meta } = splitBody(page);
	rememberArticleBody(meta.sourcePath, html);
	return meta;
}

/**
 * Every post's card data, in blog order.
 *
 * **How to use:** `fetchPosts()`.
 * **Where to use:** the blog index loader.
 * **Design:** lazy server import.
 */
export async function loadPosts(): Promise<readonly PostSummary[]> {
	const { contentStore } = await import("./content.server");
	return (await contentStore()).posts();
}

/**
 * One post's page data (body kept aside); 404 when unknown.
 *
 * **How to use:** `fetchPost({ data: { id } })`.
 * **Where to use:** the post route's loader.
 * **Design:** validated input; body split off for performance.
 */
export async function loadPost({ data }: { readonly data: z.output<typeof ContentIdSchema> }): Promise<PostMeta> {
	const { contentStore } = await import("./content.server");
	const page = await (await contentStore()).post(data.id);
	assertFound(page);
	const { html, meta } = splitBody(page);
	rememberArticleBody(meta.sourcePath, html);
	return meta;
}

export const fetchNav = createServerFn({ method: "GET" }).middleware([staticFunctionMiddleware]).handler(loadNav);

export const fetchLearningCenter = createServerFn({ method: "GET" }).middleware([staticFunctionMiddleware]).handler(loadLearningCenter);

export const fetchGuide = createServerFn({ method: "GET" }).middleware([staticFunctionMiddleware]).validator(ContentIdSchema).handler(loadGuide);

export const fetchPosts = createServerFn({ method: "GET" }).middleware([staticFunctionMiddleware]).handler(loadPosts);

export const fetchPost = createServerFn({ method: "GET" }).middleware([staticFunctionMiddleware]).validator(ContentIdSchema).handler(loadPost);
