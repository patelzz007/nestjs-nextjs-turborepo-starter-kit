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
 */
export function assertFound<TPage>(page: TPage | null): asserts page is TPage {
	if (page === null) {
		notFound({ throw: true });
	}
}

/** The handlers, named so they can be tested without the server-function transport. */
export async function loadNav(): Promise<readonly SidebarSection[]> {
	const { contentStore } = await import("./content.server");
	return sidebarSections((await contentStore()).navSections());
}

export async function loadLearningCenter(): Promise<LearningCenter> {
	const { contentStore } = await import("./content.server");
	return (await contentStore()).learningCenter();
}

export async function loadGuide({ data }: { readonly data: z.output<typeof ContentIdSchema> }): Promise<GuideMeta> {
	const { contentStore } = await import("./content.server");
	const page = await (await contentStore()).guide(data.id);
	assertFound(page);
	const { html, meta } = splitBody(page);
	rememberArticleBody(meta.sourcePath, html);
	return meta;
}

export async function loadPosts(): Promise<readonly PostSummary[]> {
	const { contentStore } = await import("./content.server");
	return (await contentStore()).posts();
}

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
