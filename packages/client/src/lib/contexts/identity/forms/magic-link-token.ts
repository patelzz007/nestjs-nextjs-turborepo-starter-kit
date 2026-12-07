import { singleQueryParam, type QueryParams } from "@kit/api-client/auth";

// ============================================
// forms/magic-link-token.ts - the token a magic-link page was opened with (@kit/magic-link)
// ============================================
// Design: SRP — names this product's parameter; the reading rule (one trimmed value) is the kit's `singleQueryParam`.

/** The query parameter a magic-link email carries its token in (`/auth/magic-link?token=`). */
export const MAGIC_LINK_TOKEN_PARAM = "token";

/**
 * The token a magic-link page was opened with: the one `?token=` value, trimmed, or `undefined` when it is missing,
 * repeated or blank. Its shape is the API's to check (a malformed token answers the same refusal as an expired one).
 *
 * **How to use:** `const token = magicLinkTokenFrom(await searchParams);`.
 * **Where to use:** each web app's `/auth/magic-link` page.
 * **Design:** SRP — this product's parameter name only; DRY — the reading rule is the kit's.
 */
export function magicLinkTokenFrom(searchParams: QueryParams): string | undefined {
	return singleQueryParam(searchParams, MAGIC_LINK_TOKEN_PARAM) ?? undefined;
}
