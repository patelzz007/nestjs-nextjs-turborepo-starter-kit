import { z } from "zod";

import { JsonObjectSchema } from "@kit/core/contracts";
import { RolloutSchema } from "@kit/feature-flag/contracts";
import { ConditionSchema } from "./conditions";

// ── Rules and flag revisions (GLOSSARY: rule, scheduled rollout, flag revision; ADR 086) ──────────
// Rollouts (fixed and scheduled shares) are `@kit/feature-flag`'s; the rule shapes here add this product's conditions.

export {
	nextRolloutChangeAt,
	PERCENTAGE_MAX,
	PERCENTAGE_MIN,
	PercentageSchema,
	rolloutPercentageAt,
	RolloutSchema,
	RolloutStepSchema,
	SCHEDULE_MAX_STEPS,
	type Rollout,
	type RolloutInput,
	type RolloutStep,
} from "@kit/feature-flag/contracts";

/** Most conditions one rule holds (they all must match). */
export const RULE_MAX_CONDITIONS = 10;
/** Most rules one flag or dynamic config holds. */
export const RULES_MAX = 50;
const RULE_NAME_MAX_LENGTH = 80;
const REASON_MIN_LENGTH = 10;
const REASON_MAX_LENGTH = 500;

/** Why a change was made: every change to a flag, override, group, config or experiment carries one. */
export const ChangeReasonSchema = z.string().trim().min(REASON_MIN_LENGTH).max(REASON_MAX_LENGTH);

const RuleBaseShape = {
	/** Stable across revisions, so an exposure names the rule that decided it. */
	id: z.uuid(),
	name: z.string().trim().min(1).max(RULE_NAME_MAX_LENGTH),
	conditions: z.array(ConditionSchema).max(RULE_MAX_CONDITIONS),
	rollout: RolloutSchema,
};

export const FlagRuleSchema = z.object(RuleBaseShape);
export type FlagRule = z.output<typeof FlagRuleSchema>;
/** A flag rule as a form holds it before parsing (its times are plain numbers until checked). */
export type FlagRuleInput = z.input<typeof FlagRuleSchema>;

function hasUniqueIds(rules: readonly { readonly id: string }[]): boolean {
	return new Set(rules.map((rule) => rule.id)).size === rules.length;
}

export const FlagRulesSchema = z.array(FlagRuleSchema).max(RULES_MAX).refine(hasUniqueIds, { error: "Every rule needs its own id" });

/** A feature flag revision's content: its ordered rules (the first one a subject matches decides). */
export const FlagRevisionContentSchema = z.object({ kind: z.literal("FLAG"), rules: FlagRulesSchema });
export type FlagRevisionContent = z.output<typeof FlagRevisionContentSchema>;

const VALUE_NAME_MAX_LENGTH = 40;
const VALUE_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CONFIG_VALUES_MAX = 20;

/** A dynamic config value's name, which rules and experiment variants refer to: `compact`, `bold-cta`. */
export const ConfigValueNameSchema = z.string().min(1).max(VALUE_NAME_MAX_LENGTH).regex(VALUE_NAME_PATTERN, "lowercase words joined by hyphens");
export type ConfigValueName = z.output<typeof ConfigValueNameSchema>;

export const ConfigNamedValueSchema = z.object({ name: ConfigValueNameSchema, value: JsonObjectSchema });
export type ConfigNamedValue = z.output<typeof ConfigNamedValueSchema>;

/** A dynamic config rule picks one of the revision's named values for the subjects it lets in. */
export const ConfigRuleSchema = z.object({ ...RuleBaseShape, valueName: ConfigValueNameSchema });
export type ConfigRule = z.output<typeof ConfigRuleSchema>;
/** A config rule as a form holds it before parsing (its times are plain numbers until checked). */
export type ConfigRuleInput = z.input<typeof ConfigRuleSchema>;

/**
 * A dynamic config revision's content: its named values (each checked against the config's declared schema
 * by the API) and its ordered rules, each naming one of those values.
 */
export const ConfigRevisionContentSchema = z
	.object({
		kind: z.literal("CONFIG"),
		values: z.array(ConfigNamedValueSchema).min(1).max(CONFIG_VALUES_MAX),
		rules: z.array(ConfigRuleSchema).max(RULES_MAX).refine(hasUniqueIds, { error: "Every rule needs its own id" }),
	})
	.refine((content) => new Set(content.values.map((value) => value.name)).size === content.values.length, { error: "Every value needs its own name", path: ["values"] })
	.refine((content) => content.rules.every((rule) => content.values.some((value) => value.name === rule.valueName)), {
		error: "A rule names a value this config doesn't have",
		path: ["rules"],
	});
export type ConfigRevisionContent = z.output<typeof ConfigRevisionContentSchema>;

export const RevisionContentSchema = z.union([FlagRevisionContentSchema, ConfigRevisionContentSchema]);
export type RevisionContent = z.output<typeof RevisionContentSchema>;

/**
 * Where a revision stands. LIVE: the one in force. PENDING: waiting for a second person (production only).
 * SUPERSEDED: an earlier live one. REJECTED / EXPIRED: a pending one that never went live.
 */
export const RevisionStatusSchema = z.enum(["LIVE", "PENDING", "SUPERSEDED", "REJECTED", "EXPIRED"]);
export type RevisionStatus = z.output<typeof RevisionStatusSchema>;

/** Where a revision came from: typed in this console, or carried from another environment. */
export const RevisionSourceSchema = z.enum(["CONSOLE", "PROMOTION", "SEED"]);
export type RevisionSource = z.output<typeof RevisionSourceSchema>;
