import type { DocsSourceKind } from "@workspace/docs-content/document";
import type { SyncedFrom } from "@workspace/docs-content/front-matter";

/**
 * Site-wide constants: names, the public origin (canonical URLs, sitemap,
 * RSS), the GitHub repository ("Edit this page"), and outbound app links.
 *
 * Override the origins with `PUBLIC_SITE_URL`, `PUBLIC_ADMIN_URL` and
 * `PUBLIC_API_DOCS_URL` in `apps/docs/.env` (`envPrefix` in vite.config.ts); the defaults are the local dev
 * ports so everything works out of the box.
 */
export const SITE_NAME = "Monorepo Docs";
export const SITE_TITLE = "Monorepo Learning Center";
export const SITE_DESCRIPTION = "Guides for the monorepo — setup, architecture, authorization, tooling, and roadmaps.";
export const BLOG_DESCRIPTION = "Engineering notes on how and why the monorepo is built the way it is.";

export const GITHUB_REPO = "patelzz007/nestjs-nextjs-turborepo-starter-kit";
export const GITHUB_URL = `https://github.com/${GITHUB_REPO}`;
export const GITHUB_BRANCH = "main";

export const SITE_URL: string = import.meta.env.PUBLIC_SITE_URL ?? "http://localhost:3002";
export const ADMIN_URL: string = import.meta.env.PUBLIC_ADMIN_URL ?? "http://localhost:3001";
export const API_DOCS_URL: string = import.meta.env.PUBLIC_API_DOCS_URL ?? "http://localhost:8080/v1/docs";

/** Top-level tabs shown in the header (internal routes first, then outbound apps). */
export interface HeaderTab {
	readonly label: string;
	readonly href: string;
	/**
	 * Routes that mark the tab active: a path matches itself and everything
	 * below it, except `/`, which only matches the home page. Empty for
	 * external links.
	 */
	readonly activePaths: readonly string[];
}

export const HEADER_TABS: readonly HeaderTab[] = [
	{ label: "Guides", href: "/", activePaths: ["/", "/docs"] },
	{ label: "Blog", href: "/blog", activePaths: ["/blog"] },
	{ label: "Endpoints", href: "/endpoints", activePaths: ["/endpoints"] },
	{ label: "Swagger", href: API_DOCS_URL, activePaths: [] },
	{ label: "Admin", href: ADMIN_URL, activePaths: [] },
];

/**
 * Route path without the build's `.html` suffix or a trailing slash
 * (`/docs.html` → `/docs`, `/docs/` → `/docs`, `/` stays `/`).
 *
 * **How to use:** `normalizePathname(location.pathname)`.
 * **Where to use:** comparing the current path with links.
 * **Design:** pure; one form for static and server-rendered URLs.
 */
export function normalizePathname(pathname: string): string {
	const trimmed = pathname.replace(/\.html$/, "").replace(/\/+$/, "");
	return trimmed === "" || trimmed === "/index" ? "/" : trimmed;
}

/**
 * Whether a tab links to another app (opens in a new tab, never "active").
 *
 * **How to use:** `isExternalTab(tab)`.
 * **Where to use:** the site header.
 * **Design:** a tab with no active paths is external by definition.
 */
export function isExternalTab(tab: HeaderTab): boolean {
	return tab.activePaths.length === 0;
}

/**
 * Whether a header tab is the active one for `pathname`.
 *
 * **How to use:** `isTabActive(tab, location.pathname)`.
 * **Where to use:** the site header.
 * **Design:** pure; a prefix match on whole path segments.
 */
export function isTabActive(tab: HeaderTab, pathname: string): boolean {
	const path = normalizePathname(pathname);
	return tab.activePaths.some((active) => path === active || (active !== "/" && path.startsWith(`${active}/`)));
}

/** The repository folder of each kind of content. */
export const CONTENT_FOLDERS: Readonly<Record<"docs" | "blog", string>> = { docs: "docs", blog: "docs/blog" };

/**
 * "Edit this page" URL for a file in a content folder.
 *
 * **How to use:** `githubEditUrl("docs", "technical/database.md")`.
 * **Where to use:** {@link editLinkOf}.
 * **Design:** pure.
 */
export function githubEditUrl(folder: "docs" | "blog", filePath: string): string {
	return `${GITHUB_URL}/blob/${GITHUB_BRANCH}/${CONTENT_FOLDERS[folder]}/${filePath}`;
}

/** Where a page is edited, and what the link says. */
export interface EditLink {
	readonly editUrl: string;
	readonly editLabel: string;
}

const GITHUB_EDIT_LABEL = "Edit on GitHub";

/** What each writing tool's edit link says (ADR 084). */
const SOURCE_EDIT_LABELS: Readonly<Record<DocsSourceKind, string>> = {
	NOTION: "Edit in Notion",
};

/**
 * A synced page is edited in its writing tool: a change made on GitHub would be overwritten. Other pages are edited
 * on GitHub.
 *
 * **How to use:** `editLinkOf("docs", filePath, frontmatter.syncedFrom)`.
 * **Where to use:** the article page's edit link.
 * **Design:** pure; labels per tool are data (OCP).
 */
export function editLinkOf(folder: "docs" | "blog", filePath: string, source: SyncedFrom | undefined): EditLink {
	if (source?.url === undefined || source.url === null) {
		return { editUrl: githubEditUrl(folder, filePath), editLabel: GITHUB_EDIT_LABEL };
	}
	return { editUrl: source.url, editLabel: SOURCE_EDIT_LABELS[source.kind] };
}

/**
 * `robots.txt`: every page may be indexed, and the sitemap (written by the Start build) lists them.
 *
 * **How to use:** `robotsTxt(SITE_URL)`.
 * **Where to use:** the `/robots.txt` route.
 * **Design:** pure.
 */
export function robotsTxt(siteUrl: string): string {
	return `User-agent: *\nAllow: /\n\nSitemap: ${new URL("/sitemap.xml", siteUrl).href}\n`;
}

/**
 * Absolute URL of a site path (canonical links, Open Graph); absolute URLs are returned unchanged.
 *
 * **How to use:** `absoluteUrl("/docs/x")`.
 * **Where to use:** SEO tags, RSS, the sitemap.
 * **Design:** pure; the site origin is a defaulted parameter (testable).
 */
export function absoluteUrl(pathOrUrl: string, siteUrl: string = SITE_URL): string {
	return new URL(pathOrUrl, siteUrl).href;
}
