import { MagicLinkCodeSchema, MagicLinkTokenSchema } from "@kit/magic-link/contracts";
import { z } from "zod";

import { canonicalEmailSchema } from "../../../schemas/api/email-address";
import { PlainMessageResponseSchema } from "../../../schemas/api/message";

/** Ask for a sign-in link by email (`POST /auth/magic-link`). */
export const MagicLinkRequestSchema = z
	.object({
		email: canonicalEmailSchema("Invalid email address").meta({ description: "The email address of the account", example: "user@example.com" }),
	})
	.strict();

export type MagicLinkRequestInput = z.output<typeof MagicLinkRequestSchema>;

/** The same answer whether or not the account exists (no account enumeration). */
export const MagicLinkRequestResponseSchema = PlainMessageResponseSchema;

export type MagicLinkRequestResponse = z.output<typeof MagicLinkRequestResponseSchema>;

/** Sign in with the link's token (`POST /auth/magic-link/redeem`): the page the email opens sends it. */
export const MagicLinkRedeemSchema = z
	.object({
		token: MagicLinkTokenSchema.meta({ description: "The token from the sign-in link (64 hex characters)" }),
	})
	.strict();

export type MagicLinkRedeemInput = z.output<typeof MagicLinkRedeemSchema>;

/** Sign in by typing the emailed code on another device (`POST /auth/magic-link/redeem-code`). */
export const MagicLinkCodeRedeemSchema = z
	.object({
		email: canonicalEmailSchema("Invalid email address").meta({ description: "The email address the link was sent to", example: "user@example.com" }),
		code: MagicLinkCodeSchema.meta({ description: "The six-digit code from the email", example: "048213" }),
	})
	.strict();

export type MagicLinkCodeRedeemInput = z.output<typeof MagicLinkCodeRedeemSchema>;
