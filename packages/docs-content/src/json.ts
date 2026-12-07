import { JsonValueSchema } from "@workspace/shared";
import type { z } from "zod";

/**
 * Text → a checked JSON value, so `JSON.parse`'s untyped result goes no further than this line. Throws on invalid
 * JSON.
 *
 * **How to use:** `SomeSchema.parse(parseJson(text))`.
 * **Where to use:** wherever this package reads a JSON file (the manifest, the navigation, the redirects).
 * **Design:** a single Zod boundary for raw JSON (rules/28; DRY).
 */
export function parseJson(text: string): z.output<typeof JsonValueSchema> {
	return JsonValueSchema.parse(JSON.parse(text));
}
