// @kit/magic-link/contracts — the wire shapes of a magic link: the token the link carries and the code a person types.
// Zod only, so browser and mobile code may import it.
import { z } from "zod";

/** Digits of the typed code (the link's fallback on another device). */
export const MAGIC_LINK_CODE_LENGTH = 6;

/** Hex characters of the link's token: 32 random bytes. */
export const MAGIC_LINK_TOKEN_LENGTH = 64;

/** The token a magic link carries: 64 lowercase hex characters. */
export const MagicLinkTokenSchema = z
	.string()
	.trim()
	.length(MAGIC_LINK_TOKEN_LENGTH, "Invalid sign-in link")
	.regex(/^[0-9a-f]+$/, "Invalid sign-in link");

export type MagicLinkToken = z.output<typeof MagicLinkTokenSchema>;

/** The code typed instead of opening the link: six digits (spaces a person may type are removed). */
export const MagicLinkCodeSchema = z
	.string()
	.transform((code: string): string => code.replaceAll(/\s/g, ""))
	.pipe(
		z
			.string()
			.length(MAGIC_LINK_CODE_LENGTH, `Enter the ${String(MAGIC_LINK_CODE_LENGTH)}-digit code`)
			.regex(/^\d+$/, `Enter the ${String(MAGIC_LINK_CODE_LENGTH)}-digit code`),
	);

export type MagicLinkCode = z.output<typeof MagicLinkCodeSchema>;
