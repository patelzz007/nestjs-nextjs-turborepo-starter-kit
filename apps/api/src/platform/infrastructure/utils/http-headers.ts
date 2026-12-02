import type { FastifyQuery } from "@workspace/shared";
import { z } from "zod";

/** A header's values as a list: its one value, its repeats, or none at all. */
const HeaderValuesSchema = z.union([z.string().transform((value: string): string[] => [value]), z.array(z.string())]).catch([]);

/** A reply header's value as a list (`getHeader` answers a number for numeric headers such as `content-length`). */
const ReplyHeaderValuesSchema = z.union([z.number().transform((value: number): string[] => [String(value)]), HeaderValuesSchema]);

/** Returns the first header value, if present and not empty. */
export function readFirstHeader(value: string | readonly string[] | undefined): string | undefined {
	// The first value only, and only when it is not empty: a repeat never stands in for an empty first value.
	return HeaderValuesSchema.parse(value)
		.slice(0, 1)
		.find((first: string): boolean => first.length > 0);
}

/** Reads one query parameter as a string (first value when repeated). */
export function readQueryParam(query: FastifyQuery, name: string): string | undefined {
	return readFirstHeader(query[name]);
}

/** Reads a reply header as a string when possible. */
export function readReplyHeader(value: string | number | string[] | undefined): string | undefined {
	return readFirstHeader(ReplyHeaderValuesSchema.parse(value));
}
