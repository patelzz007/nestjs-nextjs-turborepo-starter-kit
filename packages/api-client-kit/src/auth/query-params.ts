// ============================================
// auth/query-params.ts - reading one value from a page's query string
// ============================================
// Sign-in pages are opened with values in their query string: a magic link's `?token=`, a provider's
// `?state=&code=`. Frameworks hand them over as a record whose values may be missing, repeated (an array) or blank.
// This file is the one reading rule for all of them.
//
// Design: SRP — parsing a query value, nothing about what it means; DRY — every sign-in page uses the same rule.

import { z } from "zod";

/** A page's query parameters as frameworks hand them over (Next.js `searchParams`, a parsed `URLSearchParams`). */
export type QueryParams = Readonly<Record<string, string | readonly string[] | undefined>>;

/** A single (not repeated) value. */
const SingleValueSchema = z.string();

/**
 * The one value of `name`, trimmed, or `null` when it is missing, repeated or blank. Its shape is the API's to check:
 * this only decides whether there is exactly one value to send.
 *
 * **How to use:** `const token = singleQueryParam(await searchParams, "token");`.
 * **Where to use:** a sign-in page's server component reading the values it was opened with.
 * **Design:** SRP — one reading rule; a repeated parameter is refused rather than guessed (secure by default).
 */
export function singleQueryParam(params: QueryParams, name: string): string | null {
	const parsed = SingleValueSchema.safeParse(params[name]);
	if (!parsed.success) {
		return null;
	}
	const trimmed = parsed.data.trim();
	return trimmed.length > 0 ? trimmed : null;
}
