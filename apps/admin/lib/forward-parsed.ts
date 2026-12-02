// A control reports its choice as a plain string (a tab's value, a select's value, a `data-*` attribute); the screen
// that owns the choice wants it typed. One place reads the string through the choice's schema and forwards only what
// the schema accepts, instead of every handler repeating the same read-and-branch.
import type { z } from "zod";

/**
 * Forwards `value` to `onParsed` once `schema` reads it. A value the schema refuses is dropped: a control offers only
 * the schema's own options, so a refusal means the two drifted apart, and passing it on would put an unknown choice
 * into the URL or the query.
 */
export function forwardParsed<Output>(schema: z.ZodType<Output>, value: string | null | undefined, onParsed: (parsed: Output) => void): void {
	const parsed = schema.safeParse(value);
	if (parsed.success) {
		onParsed(parsed.data);
	}
}
