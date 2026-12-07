import { describe, expect, it } from "vitest";

import type { PermissionPair } from "../../access/access-model";
import { abilityAllowsCapability, abilityRules, type CapabilityProjection, type PermissionChecker } from "../ability-projection";

type Action = "READ" | "UPDATE";
type Resource = "DOC" | "NOTE";

const KNOWN: Readonly<Record<string, PermissionPair<Resource, Action>>> = {
	"platform:read:doc": { action: "READ", resource: "DOC" },
	"platform:update:note": { action: "UPDATE", resource: "NOTE" },
	"merchant:read:note": { action: "READ", resource: "NOTE" },
};

/** The permission behind a known slug; anything else is unknown. */
function permissionOf(slug: string): PermissionPair<Resource, Action> | null {
	return KNOWN[slug] ?? null;
}

const PLATFORM: CapabilityProjection<string, Action, Resource> = { prefix: "platform:", permissionOf };

/** An ability that allows exactly the given rules (what CASL's `Ability` answers for unconditional rules). */
function abilityOf(rules: readonly { readonly action: Action; readonly subject: Resource }[]): PermissionChecker<Action, Resource> {
	return { can: (action: Action, subject: Resource): boolean => rules.some((rule): boolean => rule.action === action && rule.subject === subject) };
}

describe("abilityRules", () => {
	it("projects each known slug of the namespace into one unconditional rule, ignoring others and unknown ones", () => {
		expect(abilityRules(["platform:read:doc", "platform:nope", "merchant:read:note", "platform:update:note"], PLATFORM)).toEqual([
			{ action: "READ", subject: "DOC" },
			{ action: "UPDATE", subject: "NOTE" },
		]);
	});

	it("answers slug checks from the ability; an unknown slug never passes", () => {
		const ability = abilityOf(abilityRules(["platform:read:doc"], PLATFORM));

		expect(abilityAllowsCapability(ability, "platform:read:doc", permissionOf)).toBe(true);
		expect(abilityAllowsCapability(ability, "platform:update:note", permissionOf)).toBe(false);
		expect(abilityAllowsCapability(ability, "platform:nope", permissionOf)).toBe(false);
	});
});
