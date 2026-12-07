import { posix } from "node:path";

import type { Link, Root } from "mdast";
import { visit } from "unist-util-visit";

import { contentId } from "./content-id";

/**
 * Cross-file links. Guides are written to read well on GitHub, so they link
 * to each other with relative paths (`./database.md#seed-data`,
 * `../apps/api/src/...`). On the site those become:
 *
 * - another guide under `docs/`     → `/docs/<id>#anchor`
 * - a post under `docs/blog/`            → `/blog/<id>#anchor`
 * - anything else in the repository, `docs/history/` included → the file on GitHub
 *
 * Heading anchors survive unchanged: the site (rehypeHeadingIds) and GitHub both slug headings with
 * `github-slugger`.
 */
export interface ContentRoots {
	/** Absolute path of the repository root (forward slashes). */
	readonly repoRoot: string;
	/** `https://github.com/<owner>/<repo>/blob/<branch>` */
	readonly githubBlobBase: string;
}

/** The parts of a VFile this plugin reads. */
interface SourceFile {
	readonly path?: string | undefined;
}

/** Posts live inside `docs/`, but their pages stay at `/blog/…`. */
const BLOG_FOLDER = "docs/blog/";
/** Dated working notes, never published (the docs site skips them): a link to one goes to GitHub. */
const HISTORY_FOLDER = "docs/history/";
const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;

/**
 * A path with forward slashes (Windows-safe).
 *
 * **Design:** pure helper.
 */
function toPosix(filePath: string): string {
	return filePath.replace(/\\/g, "/");
}

/**
 * A link split into its target and its `?query` / `#anchor` suffix.
 *
 * **Design:** pure helper, so the suffix survives every rewrite.
 */
function splitSuffix(href: string): { readonly target: string; readonly suffix: string } {
	const index = href.search(/[?#]/);
	return index < 0 ? { target: href, suffix: "" } : { target: href.slice(0, index), suffix: href.slice(index) };
}

/**
 * Rewrites a relative link found in `fromFile`; absolute, external and in-page links are returned unchanged.
 *
 * **How to use:** `resolveContentLink("./database.md#seed-data", filePath, roots)` → `/docs/technical/database#seed-data`.
 * **Where to use:** {@link remarkContentLinks}; tests.
 * **Design:** pure; one mapping for guides, posts, images and everything else (GitHub), so links read well in both
 * places.
 */
export function resolveContentLink(href: string, fromFile: string, roots: ContentRoots): string {
	if (href.length === 0 || href.startsWith("#") || href.startsWith("/") || SCHEME_PATTERN.test(href)) {
		return href;
	}
	const { target, suffix } = splitSuffix(href);
	const repoRoot = toPosix(roots.repoRoot).replace(/\/+$/, "");
	const absolute = posix.resolve(posix.dirname(toPosix(fromFile)), target);
	const relative = posix.relative(repoRoot, absolute);
	if (relative.startsWith("..") || posix.isAbsolute(relative)) {
		return href;
	}
	const isMarkdown = /\.mdx?$/.test(relative);
	if (isMarkdown && relative.startsWith(BLOG_FOLDER)) {
		return `/blog/${contentId(relative.slice(BLOG_FOLDER.length))}${suffix}`;
	}
	if (isMarkdown && relative.startsWith("docs/") && !relative.startsWith(HISTORY_FOLDER)) {
		return `/docs/${contentId(relative.slice("docs/".length))}${suffix}`;
	}
	if (relative.startsWith("docs/images/")) {
		return `/${relative.slice("docs/".length)}${suffix}`;
	}
	return `${roots.githubBlobBase}/${relative}${suffix}`;
}

/**
 * Remark plugin applying {@link resolveContentLink} to every link in a file.
 *
 * **How to use:** `.use(remarkContentLinks, roots)`.
 * **Where to use:** the docs markdown pipeline.
 * **Design:** a thin plugin over the pure resolver (testable without unified).
 */
export function remarkContentLinks(roots: ContentRoots): (tree: Root, file: SourceFile) => void {
	return (tree: Root, file: SourceFile): void => {
		const fromFile = file.path;
		if (fromFile === undefined || fromFile.length === 0) {
			return;
		}
		visit(tree, "link", (node: Link) => {
			node.url = resolveContentLink(node.url, fromFile, roots);
		});
	};
}
