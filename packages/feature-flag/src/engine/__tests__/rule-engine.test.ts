import { describe, expect, it } from "vitest";

import { epochMs } from "@kit/core/contracts";

import type { Rollout } from "../../contracts/rollout";
import type { ConfigUnderEvaluation, EngineConfigRule, EngineRule, FlagUnderEvaluation, RuleConditionModel, RuleSubjectModel } from "../engine-model";
import { RuleEngine } from "../rule-engine";

// A small product vocabulary: users, stores and devices; overrides per user then per store; two kinds of condition.
// Buckets used below (FNV-1a, see bucketing.ts): seed "checkout" — user-1 60, user-2 17; seed "layout" — user-1 94,
// user-2 75; experiment salt "s1" traffic — user-1 50, user-2 31, user-4 93; variant — user-2 39.

type Unit = "USER" | "STORE" | "DEVICE";
type OverrideUnit = "USER" | "STORE";
type OverrideSource = "OVERRIDE_USER" | "OVERRIDE_STORE";
type Attribute = "COUNTRY" | "BETA";

interface Subject {
	readonly userId: string | null;
	readonly storeId: string | null;
	readonly deviceId: string | null;
	readonly country: string | null;
	readonly beta: boolean;
	readonly now: number;
}

type Condition = { readonly attribute: "COUNTRY"; readonly values: readonly string[] } | { readonly attribute: "BETA" };

const SUBJECTS: RuleSubjectModel<Subject, Unit> = {
	unitIdOf: (subject: Subject, unit: Unit): string | null => {
		switch (unit) {
			case "USER":
				return subject.userId;
			case "STORE":
				return subject.storeId;
			case "DEVICE":
				return subject.deviceId;
		}
	},
	nowOf: (subject: Subject): number => subject.now,
	withoutSubject: (subject: Subject): Subject => ({ ...subject, userId: null, storeId: null, deviceId: null }),
};

const CONDITIONS: RuleConditionModel<Subject, Condition, Attribute> = {
	matches: (condition: Condition, subject: Subject): boolean =>
		condition.attribute === "BETA" ? subject.beta : subject.country !== null && condition.values.includes(subject.country),
	attributeOf: (condition: Condition): Attribute => condition.attribute,
};

const engine = new RuleEngine<Subject, Condition, Attribute, Unit, OverrideUnit, OverrideSource>({
	subjects: SUBJECTS,
	conditions: CONDITIONS,
	overrideLevels: [
		{ unit: "USER", source: "OVERRIDE_USER", label: "User override" },
		{ unit: "STORE", source: "OVERRIDE_STORE", label: "Store override" },
	],
});

const NOW = 1_800_000_000_000;
const HOUR_MS = 3_600_000;
const SUBJECT: Subject = { userId: "user-2", storeId: "store-1", deviceId: "device-1", country: "MY", beta: false, now: NOW };

/** A rule with the given conditions and share. */
function rule(id: string, conditions: readonly Condition[], rollout: Rollout): EngineRule<Condition> {
	return { id, name: `Rule ${id}`, conditions, rollout };
}

const EVERYONE: Rollout = { kind: "FIXED", percentage: 100 };
const NO_ONE: Rollout = { kind: "FIXED", percentage: 0 };
const HALF: Rollout = { kind: "FIXED", percentage: 50 };

/** The flag `checkout` with the given parts; overrides are `unit:id` → on. */
function flag(
	parts: Partial<Omit<FlagUnderEvaluation<"checkout", Condition, Unit, OverrideUnit>, "overrideOf">> & { readonly overrides?: Readonly<Record<string, boolean>> } = {},
): FlagUnderEvaluation<"checkout", Condition, Unit, OverrideUnit> {
	const overrides = parts.overrides ?? {};
	return {
		key: "checkout",
		defaultOn: parts.defaultOn ?? false,
		deploymentWide: parts.deploymentWide ?? false,
		rolloutUnit: parts.rolloutUnit ?? "USER",
		killed: parts.killed ?? false,
		overrideOf: (unit: OverrideUnit, subjectId: string): boolean | null => overrides[`${unit}:${subjectId}`] ?? null,
		revision: parts.revision ?? null,
	};
}

describe("RuleEngine.evaluateFlag", () => {
	it("answers off for everyone when the kill switch is thrown, before anything else", () => {
		const decision = engine.evaluateFlag(flag({ killed: true, overrides: { "USER:user-2": true } }), SUBJECT);

		expect(decision.result).toEqual({ key: "checkout", on: false, source: "KILL_SWITCH", revision: null, ruleId: null });
		expect(decision.trace).toEqual([{ step: "KILL_SWITCH", label: "Kill switch", matched: true, failedAttribute: null, detail: "Thrown: off for everyone" }]);
	});

	it("takes the first override level that has one, in the product's order", () => {
		const decision = engine.evaluateFlag(flag({ overrides: { "USER:user-2": false, "STORE:store-1": true } }), SUBJECT);

		expect(decision.result).toEqual({ key: "checkout", on: false, source: "OVERRIDE_USER", revision: null, ruleId: null });
		expect(decision.trace.at(-1)).toEqual({ step: "OVERRIDE", label: "User override", matched: true, failedAttribute: null, detail: "Forced off" });
	});

	it("skips a level the subject has no id for, and one with no override for it", () => {
		const signedOut: Subject = { ...SUBJECT, userId: null };
		const decision = engine.evaluateFlag(flag({ overrides: { "USER:user-2": false, "STORE:store-1": true } }), signedOut);
		expect(decision.result.source).toBe("OVERRIDE_STORE");
		expect(decision.trace.at(-1)?.detail).toBe("Forced on");

		expect(engine.evaluateFlag(flag({ overrides: { "STORE:store-9": true } }), SUBJECT).result.source).toBe("DEFAULT");
	});

	it("decides a deployment-wide flag for no one in particular, so a subject's override does not apply", () => {
		const decision = engine.evaluateFlag(flag({ deploymentWide: true, defaultOn: true, overrides: { "USER:user-2": false } }), SUBJECT);

		expect(decision.result).toEqual({ key: "checkout", on: true, source: "DEFAULT", revision: null, ruleId: null });
		expect(decision.trace).toEqual([
			{ step: "KILL_SWITCH", label: "Kill switch", matched: false, failedAttribute: null, detail: null },
			{ step: "OVERRIDE", label: "Flag overrides", matched: false, failedAttribute: null, detail: null },
			{ step: "DEFAULT", label: "Code default", matched: true, failedAttribute: null, detail: "On" },
		]);
	});

	it("passes over a rule whose condition fails, naming the first failed attribute, then lets the next decide", () => {
		const revision = {
			number: 4,
			rules: [rule("r-beta", [{ attribute: "COUNTRY", values: ["MY"] }, { attribute: "BETA" }], EVERYONE), rule("r-all", [], EVERYONE)],
		};
		const decision = engine.evaluateFlag(flag({ revision }), SUBJECT);

		expect(decision.result).toEqual({ key: "checkout", on: true, source: "RULE", revision: 4, ruleId: "r-all" });
		expect(decision.trace.slice(2)).toEqual([
			{ step: "RULE", label: "Rule r-beta", matched: false, failedAttribute: "BETA", detail: null },
			{ step: "RULE", label: "Rule r-all", matched: true, failedAttribute: null, detail: "Inside the share" },
		]);
	});

	it("keeps a matched rule's decision when its share is 0%: off, and still the rule's", () => {
		const decision = engine.evaluateFlag(flag({ defaultOn: true, revision: { number: 1, rules: [rule("r-none", [], NO_ONE)] } }), SUBJECT);

		expect(decision.result).toEqual({ key: "checkout", on: false, source: "RULE", revision: 1, ruleId: "r-none" });
		expect(decision.trace.at(-1)?.detail).toBe("Outside the share");
	});

	it("buckets a partial share by the flag's rollout unit", () => {
		const revision = { number: 2, rules: [rule("r-half", [], HALF)] };

		expect(engine.evaluateFlag(flag({ revision }), SUBJECT).result.on).toBe(true);
		expect(engine.evaluateFlag(flag({ revision }), { ...SUBJECT, userId: "user-1" }).result.on).toBe(false);
	});

	it("passes over a partial share the subject has no unit for, saying which unit, and falls to the default", () => {
		const revision = { number: 2, rules: [rule("r-half", [], HALF)] };
		const decision = engine.evaluateFlag(flag({ rolloutUnit: "DEVICE", revision }), { ...SUBJECT, deviceId: null });

		expect(decision.result).toEqual({ key: "checkout", on: false, source: "DEFAULT", revision: 2, ruleId: null });
		expect(decision.trace.slice(2)).toEqual([
			{ step: "RULE", label: "Rule r-half", matched: false, failedAttribute: null, detail: "A share needs the subject's device" },
			{ step: "DEFAULT", label: "Code default", matched: true, failedAttribute: null, detail: "Off" },
		]);
	});

	it("reads a scheduled share at the subject's moment", () => {
		const scheduled: Rollout = {
			kind: "SCHEDULED",
			steps: [
				{ at: epochMs(NOW + HOUR_MS), percentage: 100 },
				{ at: epochMs(NOW + 2 * HOUR_MS), percentage: 0 },
			],
		};
		const revision = { number: 3, rules: [rule("r-ramp", [], scheduled)] };

		expect(engine.evaluateFlag(flag({ revision }), SUBJECT).result.on).toBe(false);
		expect(engine.evaluateFlag(flag({ revision }), { ...SUBJECT, now: NOW + HOUR_MS }).result.on).toBe(true);
	});
});

type Value = Readonly<Record<string, string>>;

const DEFAULT_VALUE: Value = { layout: "default" };
const VALUES = [
	{ name: "control", value: { layout: "control" } },
	{ name: "bold", value: { layout: "bold" } },
];

/** A config rule giving `valueName`. */
function configRule(id: string, conditions: readonly Condition[], rollout: Rollout, valueName: string): EngineConfigRule<Condition> {
	return { ...rule(id, conditions, rollout), valueName };
}

/** The config `layout` with the given parts. */
function config(parts: Partial<ConfigUnderEvaluation<"layout", Condition, Unit, Value>> = {}): ConfigUnderEvaluation<"layout", Condition, Unit, Value> {
	return {
		key: "layout",
		defaultValue: DEFAULT_VALUE,
		rolloutUnit: parts.rolloutUnit ?? "USER",
		revision: parts.revision ?? null,
		experiment: parts.experiment ?? null,
	};
}

const EXPERIMENT = {
	id: "exp-1",
	salt: "s1",
	trafficPercentage: 50,
	variants: [
		{ valueName: "control", allocation: 30 },
		{ valueName: "bold", allocation: 70 },
	],
};

describe("RuleEngine.evaluateConfig", () => {
	it("gives the code default when there is no revision", () => {
		const decision = engine.evaluateConfig(config(), SUBJECT);

		expect(decision.result).toEqual({
			key: "layout",
			revision: null,
			valueName: null,
			value: DEFAULT_VALUE,
			source: "DEFAULT",
			ruleId: null,
			experimentId: null,
			variant: null,
		});
		expect(decision.trace).toEqual([{ step: "DEFAULT", label: "Code default", matched: true, failedAttribute: null, detail: null }]);
	});

	it("gives a taking-part subject its experiment variant", () => {
		const decision = engine.evaluateConfig(config({ revision: { number: 2, values: VALUES, rules: [] }, experiment: EXPERIMENT }), SUBJECT);

		expect(decision.result).toEqual({
			key: "layout",
			revision: 2,
			valueName: "bold",
			value: { layout: "bold" },
			source: "EXPERIMENT",
			ruleId: null,
			experimentId: "exp-1",
			variant: "bold",
		});
		expect(decision.trace).toEqual([{ step: "EXPERIMENT", label: "Running experiment", matched: true, failedAttribute: null, detail: "Variant bold" }]);
	});

	it("traces a subject outside the experiment's traffic as not taking part, then lets the rules decide", () => {
		const revision = { number: 2, values: VALUES, rules: [configRule("c-all", [], EVERYONE, "control")] };
		const decision = engine.evaluateConfig(config({ revision, experiment: EXPERIMENT }), { ...SUBJECT, userId: "user-4" });

		expect(decision.result).toEqual({
			key: "layout",
			revision: 2,
			valueName: "control",
			value: { layout: "control" },
			source: "RULE",
			ruleId: "c-all",
			experimentId: null,
			variant: null,
		});
		expect(decision.trace).toEqual([
			{ step: "EXPERIMENT", label: "Running experiment", matched: false, failedAttribute: null, detail: "Not taking part" },
			{ step: "RULE", label: "Rule c-all", matched: true, failedAttribute: null, detail: "Value control" },
		]);
	});

	it("does not take part when the variants don't reach the bucket or name a value the revision lacks", () => {
		const revision = { number: 2, values: VALUES, rules: [] };
		const short = { ...EXPERIMENT, variants: [{ valueName: "control", allocation: 10 }] };
		const unknown = { ...EXPERIMENT, variants: [{ valueName: "missing", allocation: 100 }] };

		expect(engine.evaluateConfig(config({ revision, experiment: short }), SUBJECT).trace.at(0)?.detail).toBe("Not taking part");
		expect(engine.evaluateConfig(config({ revision, experiment: unknown }), SUBJECT).trace.at(0)?.detail).toBe("Not taking part");
	});

	it("skips the experiment silently without a revision or the subject's unit", () => {
		expect(engine.evaluateConfig(config({ experiment: EXPERIMENT }), SUBJECT).trace).toHaveLength(1);
		const revision = { number: 2, values: VALUES, rules: [] };
		expect(engine.evaluateConfig(config({ revision, experiment: EXPERIMENT }), { ...SUBJECT, userId: null }).result.source).toBe("DEFAULT");
	});

	it("runs config rules like flag rules: a failed condition, a missing unit, then the share decides", () => {
		const revision = {
			number: 5,
			values: VALUES,
			rules: [configRule("c-beta", [{ attribute: "BETA" }], EVERYONE, "bold"), configRule("c-most", [], { kind: "FIXED", percentage: 80 }, "control")],
		};
		const inside = engine.evaluateConfig(config({ revision }), SUBJECT);
		expect(inside.result).toEqual({
			key: "layout",
			revision: 5,
			valueName: "control",
			value: { layout: "control" },
			source: "RULE",
			ruleId: "c-most",
			experimentId: null,
			variant: null,
		});

		const outside = engine.evaluateConfig(config({ revision }), { ...SUBJECT, userId: "user-1" });
		expect(outside.result).toEqual({ key: "layout", revision: 5, valueName: null, value: DEFAULT_VALUE, source: "RULE", ruleId: "c-most", experimentId: null, variant: null });
		expect(outside.trace.at(-1)?.detail).toBe("Outside the share: the code default");

		const noUnit = engine.evaluateConfig(config({ revision }), { ...SUBJECT, userId: null });
		expect(noUnit.result.source).toBe("DEFAULT");
		expect(noUnit.trace.map((step) => step.detail)).toEqual([null, "A share needs the subject's user", null]);
		expect(noUnit.trace.at(0)?.failedAttribute).toBe("BETA");
	});

	it("falls back to the code default when a let-in rule names a value the revision lacks", () => {
		const revision = { number: 6, values: VALUES, rules: [configRule("c-gone", [], EVERYONE, "retired")] };

		expect(engine.evaluateConfig(config({ revision }), SUBJECT).result).toEqual({
			key: "layout",
			revision: 6,
			valueName: null,
			value: DEFAULT_VALUE,
			source: "RULE",
			ruleId: "c-gone",
			experimentId: null,
			variant: null,
		});
	});
});
