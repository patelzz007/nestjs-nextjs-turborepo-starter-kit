import { z } from "zod";

import { docIcon, sectionIcon, type IconName } from "./icons";

/**
 * Sidebar / landing navigation, built from the repo-root `docs/meta.json`:
 *
 * ```json
 * { "pages": ["--- Getting Started ---", "getting-started", "README", "--- Tooling ---", "prisma"] }
 * ```
 *
 * A `--- Label ---` entry starts a section; every other entry is a guide id
 * (the file path under `docs/` without `.md`). Guides not listed in
 * `meta.json` still get a page and appear under "More Guides", except pages
 * tagged `superseded` (kept only for history).
 */

export const DocsMetaSchema = z
	.object({
		title: z.string().optional(),
		pages: z.array(z.string().min(1)),
	})
	.strict();

export type DocsMeta = z.output<typeof DocsMetaSchema>;

/** The fields navigation needs from a guide's frontmatter. */
export interface GuideSummary {
	readonly id: string;
	readonly title: string;
	readonly description: string;
	readonly tags: readonly string[];
}

export interface NavItem {
	readonly id: string;
	readonly title: string;
	readonly description: string;
	readonly href: string;
	readonly icon: IconName;
}

export interface NavSection {
	readonly title: string;
	readonly icon: IconName;
	readonly items: readonly NavItem[];
}

export const MORE_GUIDES_SECTION = "More Guides";
const HIDDEN_TAG = "superseded";
const SEPARATOR_PATTERN = /^---\s*(?<title>.+?)\s*---$/;

const DOCS_PREFIX = "/docs/";

/**
 * Public URL of a guide. Ids keep their case (`README`, `ADDING-A-FEATURE`).
 *
 * **How to use:** `docHref("technical/database")` → `/docs/technical/database`.
 * **Where to use:** every link to a guide.
 * **Design:** pure; the inverse of {@link guideIdFromPath}.
 */
export function docHref(id: string): string {
	return `${DOCS_PREFIX}${id}`;
}

/**
 * The guide a path shows (`/docs/technical/database` → `technical/database`), or `null` off the guides.
 *
 * **How to use:** `guideIdFromPath(location.pathname)`.
 * **Where to use:** the sidebar's current-page highlight.
 * **Design:** pure; the inverse of {@link docHref}.
 */
export function guideIdFromPath(pathname: string): string | null {
	return pathname.startsWith(DOCS_PREFIX) && pathname.length > DOCS_PREFIX.length ? decodeURIComponent(pathname.slice(DOCS_PREFIX.length)) : null;
}

/**
 * A guide as a sidebar item (title, description, link, icon).
 *
 * **Design:** pure mapping.
 */
function toNavItem(guide: GuideSummary): NavItem {
	return { id: guide.id, title: guide.title, description: guide.description, href: docHref(guide.id), icon: docIcon(guide.id) };
}

/**
 * Builds the ordered sidebar sections from `meta.json` + every guide. Guides `meta.json` does not list (and that
 * are not superseded) go to a final "More guides" section, so nothing published is unreachable.
 *
 * **How to use:** `buildNavSections(meta, guides)`.
 * **Where to use:** the server content loader.
 * **Design:** pure; the order comes from data, not code.
 */
export function buildNavSections(meta: DocsMeta, guides: readonly GuideSummary[]): readonly NavSection[] {
	const byId = new Map(guides.map((guide) => [guide.id, guide]));
	const sections: { title: string; items: NavItem[] }[] = [];
	const listed = new Set<string>();
	let current: { title: string; items: NavItem[] } | undefined;

	for (const entry of meta.pages) {
		const separator = SEPARATOR_PATTERN.exec(entry);
		if (separator !== null) {
			// The title group always matches with the separator; `join` reads it as a string.
			current = { title: [separator.groups?.title].join(""), items: [] };
			sections.push(current);
			continue;
		}
		const guide = byId.get(entry);
		if (guide === undefined || listed.has(entry)) {
			continue;
		}
		if (current === undefined) {
			current = { title: "Guides", items: [] };
			sections.push(current);
		}
		listed.add(entry);
		current.items.push(toNavItem(guide));
	}

	const unlisted = guides
		.filter((guide) => !listed.has(guide.id) && !guide.tags.includes(HIDDEN_TAG))
		.sort((a, b) => a.title.localeCompare(b.title))
		.map(toNavItem);
	if (unlisted.length > 0) {
		sections.push({ title: MORE_GUIDES_SECTION, items: unlisted });
	}

	return sections.filter((section) => section.items.length > 0).map((section) => ({ ...section, icon: sectionIcon(section.title) }));
}

/** What the guide tree draws for one guide: every page carries the tree, so it carries nothing else. */
export type SidebarItem = Pick<NavItem, "id" | "title" | "icon">;

export interface SidebarSection {
	readonly title: string;
	readonly items: readonly SidebarItem[];
}

/**
 * The sections trimmed to what the guide tree draws (no descriptions or links: those are rebuilt from the id).
 *
 * **How to use:** `sidebarSections(sections)`.
 * **Where to use:** the page payload every route carries.
 * **Design:** smaller payload on every page (performance).
 */
export function sidebarSections(sections: readonly NavSection[]): readonly SidebarSection[] {
	return sections.map((section) => ({ title: section.title, items: section.items.map((item) => ({ id: item.id, title: item.title, icon: item.icon })) }));
}

/**
 * Sidebar order as one list (drives previous / next links).
 *
 * **How to use:** `flattenNav(sections)`.
 * **Where to use:** {@link findNeighbours}; search.
 * **Design:** pure.
 */
export function flattenNav(sections: readonly NavSection[]): readonly NavItem[] {
	return sections.flatMap((section) => section.items);
}

export interface Neighbours {
	readonly previous: NavItem | null;
	readonly next: NavItem | null;
}

/**
 * Previous / next guide in sidebar order (`null` at either end or when not in the sidebar).
 *
 * **How to use:** `const { previous, next } = findNeighbours(sections, id)`.
 * **Where to use:** the guide page's pager.
 * **Design:** pure.
 */
export function findNeighbours(sections: readonly NavSection[], id: string): Neighbours {
	const flat = flattenNav(sections);
	const index = flat.findIndex((item) => item.id === id);
	if (index < 0) {
		return { previous: null, next: null };
	}
	return { previous: flat[index - 1] ?? null, next: flat[index + 1] ?? null };
}

/**
 * The section a guide sits in (for breadcrumbs), if any.
 *
 * **How to use:** `findSection(sections, id)?.title`.
 * **Where to use:** the guide page's breadcrumb.
 * **Design:** pure.
 */
export function findSection(sections: readonly NavSection[], id: string): NavSection | null {
	return sections.find((section) => section.items.some((item) => item.id === id)) ?? null;
}

/** Stable id for a content file path; the renderer owns it (relative links resolve to the same ids). */
export { contentId } from "@workspace/docs-renderer/markdown/content-id";

/**
 * Anchor id for a section heading on the learning-center page: `Architecture & Auth` → `architecture-auth`.
 *
 * **How to use:** `<section id={sectionSlug(title)}>`.
 * **Where to use:** the learning center.
 * **Design:** pure.
 */
export function sectionSlug(title: string): string {
	return title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

/** Number of colour tones the learning-center icon tiles cycle through (`--tile-1` … `--tile-6`). */
export const TILE_TONES = 6;

/**
 * 1-based tile tone for the card at `index` within its section.
 *
 * **How to use:** `style={{ "--tile": tileTone(index) }}`.
 * **Where to use:** the learning center's icon tiles.
 * **Design:** pure cycle over {@link TILE_TONES}.
 */
export function tileTone(index: number): number {
	return (index % TILE_TONES) + 1;
}
