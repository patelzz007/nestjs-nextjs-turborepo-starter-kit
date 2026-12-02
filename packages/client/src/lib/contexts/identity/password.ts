// ============================================
// lib/contexts/identity/password.ts -Password strength scoring
// ============================================
// Pure, testable helper powering the PasswordStrengthMeter in both apps.
// Deliberately mirrors the same rules as `strongPassword` in the shared
// package (length 8+, upper, lower, digit, special) so the UI's feedback and
// the server's validation never disagree.

import { z } from "zod";

/** 0–4 score tiers — the type is derived from the schema (rule 5). */
export const PasswordScoreSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);

export type PasswordScore = z.output<typeof PasswordScoreSchema>;

export const PasswordStrengthCriterionSchema = z.object({
	/** Human-readable criterion label. */
	label: z.string(),
	/** Whether this criterion is currently met. */
	met: z.boolean(),
});

export const PasswordStrengthResultSchema = z.object({
	/** 0–4 (0 = empty/very weak, 4 = strong). */
	score: PasswordScoreSchema,
	/** Human-readable label for the current score. */
	label: z.string(),
	/** Percentage (0–100) for the meter bar width. */
	percent: z.number(),
	/** List of the specific criteria that are still unmet (for checklist UI). */
	missing: z.array(z.string()),
	/** Every criterion with its met state, so the meter can render ✓/✗ per row. */
	criteria: z.array(PasswordStrengthCriterionSchema),
});

export type PasswordStrengthResult = z.output<typeof PasswordStrengthResultSchema>;

const CRITERIA: readonly { readonly key: string; readonly test: (value: string) => boolean; readonly label: string }[] = [
	{ key: "length", test: (value) => value.length >= 8, label: "At least 8 characters" },
	{ key: "upper", test: (value) => /[A-Z]/.test(value), label: "An uppercase letter" },
	{ key: "lower", test: (value) => /[a-z]/.test(value), label: "A lowercase letter" },
	{ key: "digit", test: (value) => /[0-9]/.test(value), label: "A number" },
	{ key: "special", test: (value) => /[^a-zA-Z0-9]/.test(value), label: "A special character" },
];

/** What each score reads as — a `Record` over the score tiers, so every tier has a label. */
const LABEL_BY_SCORE: Readonly<Record<PasswordScore, string>> = {
	0: "Very weak",
	1: "Weak",
	2: "Fair",
	3: "Good",
	4: "Strong",
};

/** The highest score: meeting four or all five criteria. */
const MAX_SCORE = 4;

/**
 * Score a password 0–4 based on how many of the five criteria it meets.
 * An empty password scores 0. Passing all five scores 4.
 */
export function passwordStrength(password: string): PasswordStrengthResult {
	const met: number = CRITERIA.filter((c) => c.test(password)).length;

	// Score = number of met criteria (0–4), except an empty password is always 0. Parsed with the score schema so
	// the result is a literal PasswordScore without a type assertion (the repo bans `as` casts).
	const score: PasswordScore = password.length === 0 ? 0 : PasswordScoreSchema.parse(Math.min(met, MAX_SCORE));
	// `missing` is deliberately mutable here: the schema-derived
	// `PasswordStrengthResult.missing` is `string[]` (rule 5), and the value is
	// never mutated after construction anyway.
	const missing: string[] = CRITERIA.filter((c) => !c.test(password)).map((c) => c.label);

	return {
		score,
		label: LABEL_BY_SCORE[score],
		percent: score * 25,
		missing,
		criteria: CRITERIA.map((c) => ({ label: c.label, met: c.test(password) })),
	};
}
