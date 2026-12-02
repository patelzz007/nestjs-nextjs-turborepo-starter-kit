import { z } from "zod";

/** Narrows a caught value to an Error, at the `catch`: `caughtMessage(CaughtErrorSchema.safeParse(error), String(error))`. */
export const CaughtErrorSchema = z.instanceof(Error);

/** A caught value's words: the Error's message, or the thrown value as text when it was not an Error. */
export function caughtMessage(parsed: z.ZodSafeParseResult<Error>, asText: string): string {
	return parsed.success ? parsed.data.message : asText;
}
