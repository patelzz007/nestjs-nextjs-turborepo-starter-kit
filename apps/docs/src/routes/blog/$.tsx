import { createFileRoute, redirect } from "@tanstack/react-router";
import type { ReactElement } from "react";

import { ArticlePage } from "@/components/article-page";
import { postHref } from "@/lib/blog";
import { PERMANENT_REDIRECT_STATUS, redirectTarget } from "@/lib/redirects";
import { pageHead } from "@/lib/seo";
import { fetchPost } from "@/server/functions";

export const Route = createFileRoute("/blog/$")({
	beforeLoad: ({ params }) => {
		const target = redirectTarget(postHref(params._splat ?? ""));
		if (target !== null) {
			redirect({ href: target, statusCode: PERMANENT_REDIRECT_STATUS, throw: true });
		}
	},
	loader: ({ params }) => fetchPost({ data: { id: params._splat ?? "" } }),
	head: ({ loaderData }) =>
		loaderData === undefined
			? { meta: [] }
			: pageHead({
					title: loaderData.title,
					description: loaderData.description ?? "",
					path: postHref(loaderData.id),
					image: loaderData.coverImage,
					type: "article",
					breadcrumbs: [
						{ name: "Blog", path: "/blog" },
						{ name: loaderData.title, path: postHref(loaderData.id) },
					],
				}),
	component: PostRoute,
});

/**
 * One blog post (keyed by id, so moving between posts starts fresh).
 *
 * **Design:** a thin route view over loader data.
 */
function PostRoute(): ReactElement {
	const page = Route.useLoaderData();
	return <ArticlePage key={page.id} page={page} />;
}
