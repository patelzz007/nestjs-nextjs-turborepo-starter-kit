// Fixtures for the Releases console's tests (feature flags, dynamic configs, groups, experiments). Each one is parsed
// by the shared schema the API answers with, so a fixture the contract would refuse fails here first.

import {
	DynamicConfigDetailSchema,
	epochMs,
	ExperimentSchema,
	FeatureFlagDetailSchema,
	FlagGroupSchema,
	FlagOverrideSchema,
	RevisionSchema,
	type DynamicConfigDetail,
	type EpochMs,
	type Experiment,
	type FeatureFlagDetail,
	type FlagGroup,
	type FlagOverride,
	type Revision,
} from "@workspace/shared";

/** The clock every release fixture is stamped with. */
export const RELEASE_FIXTURE_NOW: EpochMs = epochMs(1_790_812_800_000);
/** A day before it. */
export const RELEASE_FIXTURE_YESTERDAY: EpochMs = epochMs(RELEASE_FIXTURE_NOW - 86_400_000);

export const ADA_USER_ID = "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1a01";
export const GRACE_USER_ID = "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1a02";
export const STAFF_RULE_ID = "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1b01";
export const EVERYONE_RULE_ID = "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1b02";

/** A flag revision: staff get it, then half of everyone else; `fields` change what one test needs. */
export function flagRevision(fields: Partial<Revision> = {}): Revision {
	return RevisionSchema.parse({
		id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1c01",
		number: 3,
		status: "LIVE",
		content: {
			kind: "FLAG",
			rules: [
				{ id: STAFF_RULE_ID, name: "Staff first", conditions: [{ attribute: "PLATFORM_STAFF", is: true }], rollout: { kind: "FIXED", percentage: 100 } },
				{
					id: EVERYONE_RULE_ID,
					name: "Everyone, gradually",
					conditions: [],
					rollout: {
						kind: "SCHEDULED",
						steps: [
							{ at: RELEASE_FIXTURE_YESTERDAY, percentage: 10 },
							{ at: RELEASE_FIXTURE_NOW, percentage: 50 },
						],
					},
				},
			],
		},
		reason: "Roll out after the staff trial",
		source: "CONSOLE",
		promotedFrom: null,
		authorUserId: ADA_USER_ID,
		authorName: "Ada",
		createdAt: RELEASE_FIXTURE_YESTERDAY,
		decidedAt: RELEASE_FIXTURE_YESTERDAY,
		decidedByName: "Grace",
		decisionReason: "Looks right",
		expiresAt: null,
		...fields,
	});
}

/** A config revision with two values, the bold one for staff. */
export function configRevision(fields: Partial<Revision> = {}): Revision {
	return RevisionSchema.parse({
		...flagRevision(),
		id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1c11",
		content: {
			kind: "CONFIG",
			values: [
				{ name: "standard", value: { emphasis: "standard" } },
				{ name: "bold", value: { emphasis: "bold" } },
			],
			rules: [
				{ id: STAFF_RULE_ID, name: "Staff see bold", conditions: [{ attribute: "PLATFORM_STAFF", is: true }], rollout: { kind: "FIXED", percentage: 100 }, valueName: "bold" },
			],
		},
		...fields,
	});
}

/** A user override forcing the flag on. */
export function flagOverride(fields: Partial<FlagOverride> = {}): FlagOverride {
	return FlagOverrideSchema.parse({
		id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1d01",
		key: "customer-tiers",
		unit: "USER",
		subjectId: GRACE_USER_ID,
		subjectName: "Grace Hopper",
		tenantName: null,
		on: true,
		reason: "Support case 42",
		updatedAt: RELEASE_FIXTURE_YESTERDAY,
		updatedByName: "Ada",
		...fields,
	});
}

/** The customer tiers flag, live at revision 3 with one override and a day of exposures. */
export function featureFlagDetail(fields: Partial<FeatureFlagDetail> = {}): FeatureFlagDetail {
	return FeatureFlagDetailSchema.parse({
		key: "customer-tiers",
		title: "Customer tiers",
		description: "Bronze, silver and gold tiers for regular customers.",
		rolloutUnit: "USER",
		apps: ["web", "mobile"],
		defaultOn: false,
		killSwitch: { on: false, reason: null, changedAt: null, changedByName: null },
		liveRevision: 3,
		ruleCount: 2,
		pendingRevision: null,
		overrideCount: 1,
		updatedAt: RELEASE_FIXTURE_YESTERDAY,
		readyToRemove: null,
		exposures24h: 1250,
		live: flagRevision(),
		pending: null,
		overrides: [flagOverride()],
		exposures: {
			last24h: [
				{ source: "RULE", ruleId: STAFF_RULE_ID, value: "on", exposures: 900, subjects: 40 },
				{ source: "DEFAULT", ruleId: null, value: "off", exposures: 350, subjects: 120 },
			],
			last7d: [{ source: "RULE", ruleId: STAFF_RULE_ID, value: "on", exposures: 5100, subjects: 60 }],
			lastExposureAt: RELEASE_FIXTURE_NOW,
		},
		...fields,
	});
}

/** The staff group: one condition, named by the customer tiers flag. */
export function flagGroup(fields: Partial<FlagGroup> = {}): FlagGroup {
	return FlagGroupSchema.parse({
		id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1e01",
		key: "staff",
		name: "Staff",
		description: "Everyone on the platform team",
		definition: { kind: "CONDITIONS", conditions: [{ attribute: "PLATFORM_STAFF", is: true }] },
		memberCount: 0,
		usedBy: [{ kind: "FLAG", key: "customer-tiers" }],
		updatedAt: RELEASE_FIXTURE_YESTERDAY,
		updatedByName: "Ada",
		...fields,
	});
}

/** A draft experiment on the claim button: standard against bold, half each. */
export function experiment(fields: Partial<Experiment> = {}): Experiment {
	return ExperimentSchema.parse({
		id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1f01",
		key: "bold-claim-button",
		configKey: "reward-claim-cta",
		rolloutUnit: "USER",
		status: "DRAFT",
		name: "Bold claim button",
		hypothesis: "A bolder button leads more people to claim",
		trafficPercentage: 40,
		variants: [
			{ valueName: "standard", allocation: 50 },
			{ valueName: "bold", allocation: 50 },
		],
		controlValueName: "standard",
		primaryMetric: "reward-claims",
		guardrailMetrics: ["sign-ins"],
		plannedEndAt: null,
		startedAt: null,
		stoppedAt: null,
		conclusion: null,
		createdByName: "Ada",
		updatedAt: RELEASE_FIXTURE_YESTERDAY,
		...fields,
	});
}

/** The reward claim button's config, live with two values. */
export function dynamicConfigDetail(fields: Partial<DynamicConfigDetail> = {}): DynamicConfigDetail {
	return DynamicConfigDetailSchema.parse({
		key: "reward-claim-cta",
		title: "Reward claim button",
		description: "How the claim button is drawn.",
		rolloutUnit: "USER",
		apps: ["web"],
		defaultValue: { emphasis: "standard" },
		valueJsonSchema: { type: "object", properties: { emphasis: { type: "string" } } },
		liveRevision: 3,
		valueCount: 2,
		ruleCount: 1,
		pendingRevision: null,
		runningExperimentId: null,
		updatedAt: RELEASE_FIXTURE_YESTERDAY,
		exposures24h: 300,
		live: configRevision(),
		pending: null,
		exposures: { last24h: [{ source: "RULE", ruleId: STAFF_RULE_ID, value: "bold", exposures: 300, subjects: 12 }], last7d: [], lastExposureAt: RELEASE_FIXTURE_NOW },
		...fields,
	});
}
