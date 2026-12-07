import { z } from "zod";

import type { Manifest } from "./manifest.ts";
import { siteUrlFor } from "./slug.ts";

/**
 * `docs/sync/redirects.json`: every old address of a page that moved, built from the manifest's slug history.
 * The site answers each with a permanent redirect. A list that would mislead a reader never reaches the site:
 * `redirectProblems` is a workspace-level check, so a bad list blocks the batch.
 */

export const RedirectSchema = z.object({ from: z.string().min(1), to: z.string().min(1) }).strict();
export type Redirect = z.output<typeof RedirectSchema>;
export const RedirectsSchema = z.array(RedirectSchema);

const JSON_INDENT = "\t";

/**
 * Every redirect the manifest implies (each previous slug → the page's current address), sorted by old address.
 *
 * **How to use:** `const redirects = buildRedirects(manifest); redirectProblems(redirects, manifest)`.
 * **Where to use:** the sync engine, before it writes `docs/sync/redirects.json`.
 * **Design:** pure derivation from the manifest (single source of truth: the slug history).
 */
export function buildRedirects(manifest: Manifest): readonly Redirect[] {
	return manifest.entries
		.flatMap((entry) => {
			const to = siteUrlFor(entry.slug, entry.collection);
			return entry.previousSlugs.map((slug): Redirect => ({ from: siteUrlFor(slug, entry.collection), to }));
		})
		.sort((left, right) => (left.from < right.from ? -1 : Number(left.from > right.from)));
}

/**
 * What is wrong with a redirect list, in words; empty when it is safe to publish. Catches an old address claimed
 * twice, a loop to itself, a redirect away from a live page, and a redirect to a page that does not exist.
 *
 * **How to use:** `if (redirectProblems(redirects, manifest).length > 0) stopTheBatch()`.
 * **Where to use:** the sync engine's workspace-level checks.
 * **Design:** pure validation that returns reasons rather than throwing, so every problem is reported at once.
 */
export function redirectProblems(redirects: readonly Redirect[], manifest: Manifest): readonly string[] {
	const live = new Set(manifest.entries.map((entry) => siteUrlFor(entry.slug, entry.collection)));
	const seen = new Set<string>();
	return redirects.flatMap((redirect): string[] => {
		const problems: string[] = [];
		if (seen.has(redirect.from)) {
			problems.push(`Two pages claim the old address ${redirect.from}.`);
		}
		seen.add(redirect.from);
		if (redirect.from === redirect.to) {
			problems.push(`${redirect.from} redirects to itself.`);
		} else if (live.has(redirect.from)) {
			problems.push(`${redirect.from} is a live page, so it cannot also redirect to ${redirect.to}.`);
		}
		if (!live.has(redirect.to)) {
			problems.push(`${redirect.from} redirects to ${redirect.to}, which is not a page.`);
		}
		return problems;
	});
}

/**
 * The redirect list as stored: tab-indented and newline-terminated.
 *
 * **How to use:** `await writeFile(REDIRECTS_PATH, serialiseRedirects(redirects))`.
 * **Where to use:** the sync engine.
 * **Design:** deterministic serialisation (stable diffs).
 */
export function serialiseRedirects(redirects: readonly Redirect[]): string {
	return `${JSON.stringify(redirects, null, JSON_INDENT)}\n`;
}
