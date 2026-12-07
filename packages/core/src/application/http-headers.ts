// ============================================
// application/http-headers.ts - one value from a header, a query parameter or a reply header
// ============================================
// HTTP frameworks hand headers and query values over as a string, a list of repeats, a number (`content-length`) or
// nothing. These readers answer the first non-empty value, so every caller reads them the same way.
//
// Design: SRP — reading values only; framework-free (any `Record` of header values works).

import { z } from "zod";

/** A request's query values as frameworks hand them over: one value, its repeats, or none. */
export type QueryValues = Readonly<Record<string, string | readonly string[] | undefined>>;

/** A header's values as a list: its one value, its repeats, or none at all. */
const HeaderValuesSchema = z.union([z.string().transform((value: string): string[] => [value]), z.array(z.string())]).catch([]);

/** A reply header's value as a list (`getHeader` answers a number for numeric headers such as `content-length`). */
const ReplyHeaderValuesSchema = z.union([z.number().transform((value: number): string[] => [String(value)]), HeaderValuesSchema]);

/**
 * The first value of a header, if present and not empty. A repeat never stands in for an empty first value.
 *
 * **How to use:** `const language = readFirstHeader(request.headers["accept-language"]);`.
 * **Where to use:** any request header read in middleware, guards or adapters.
 * **Design:** SRP — one reading rule for every header (DRY).
 */
export function readFirstHeader(value: string | readonly string[] | undefined): string | undefined {
	return HeaderValuesSchema.parse(value)
		.slice(0, 1)
		.find((first: string): boolean => first.length > 0);
}

/**
 * One query parameter as a string (the first value when repeated).
 *
 * **How to use:** `const client = readQueryParam(request.query, "client");`.
 * **Where to use:** routes that read an optional query value outside their validated query schema.
 * **Design:** DRY — the header rule applied to a query map.
 */
export function readQueryParam(query: QueryValues, name: string): string | undefined {
	return readFirstHeader(query[name]);
}

/**
 * A reply header as a string when possible (numbers as their text).
 *
 * **How to use:** `const policy = readReplyHeader(reply.getHeader("content-security-policy"));`.
 * **Where to use:** hooks that inspect or amend a reply's headers.
 * **Design:** DRY — the header rule after normalising numbers.
 */
export function readReplyHeader(value: string | number | readonly string[] | undefined): string | undefined {
	return readFirstHeader(ReplyHeaderValuesSchema.parse(value));
}
