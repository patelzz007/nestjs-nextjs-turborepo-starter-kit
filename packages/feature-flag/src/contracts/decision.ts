import { z } from "zod";

// ── Decisions (GLOSSARY: decision source, decision trace) ────────────────────────────────────────
// The engine's own vocabulary. A product adds one decision source per override level (`OVERRIDE_USER`, …) to
// `ENGINE_DECISION_SOURCES` when it writes its result schema.

/** The steps of an explained decision, in the order the engine takes them. */
export const DecisionStepKindSchema = z.enum(["KILL_SWITCH", "OVERRIDE", "RULE", "EXPERIMENT", "DEFAULT"]);
export type DecisionStepKind = z.output<typeof DecisionStepKindSchema>;

/** What decided a value, apart from an override (whose source names its level and is the product's). */
export type EngineDecisionSource = "KILL_SWITCH" | "RULE" | "EXPERIMENT" | "DEFAULT";

/** The engine's own decision sources, for a product's `z.enum([...ENGINE_DECISION_SOURCES, "OVERRIDE_USER", …])`. */
export const ENGINE_DECISION_SOURCES: readonly EngineDecisionSource[] = ["KILL_SWITCH", "RULE", "EXPERIMENT", "DEFAULT"];
