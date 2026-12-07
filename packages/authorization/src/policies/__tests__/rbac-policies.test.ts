import { describe, expect, it } from "vitest";

import {
	assertProtectedRolesKeepAHolder,
	distinctPermissionPairs,
	RbacEscalationPolicy,
	resolvePermissionHolders,
	SeparationOfDutiesPolicy,
	type RbacActor,
	type SeparationOfDutyRule,
} from "../rbac-policies";

/** The refusal the product would throw. */
class Denied extends Error {}

/** The error an action throws, or null when it passes. */
function outcomeOf(action: () => void): Error | null {
	try {
		action();
		return null;
	} catch (error) {
		return error instanceof Error ? error : null;
	}
}

const POLICY = new RbacEscalationPolicy((): Error => new Denied("PERMISSION_DENIED"));
const ADMIN: RbacActor = { userId: "admin", isSuperAdmin: false };
const ROOT: RbacActor = { userId: "root", isSuperAdmin: true };

describe("RbacEscalationPolicy", () => {
	it("exempts a SuperAdmin from every rule", () => {
		expect(POLICY.needsReachCheck(ROOT)).toBe(false);
		expect(() => {
			POLICY.assertNotSelf(ROOT, "root");
			POLICY.assertCanManageAccount(ROOT, { userId: "other", isSuperAdmin: true });
			POLICY.assertNotHoldingRole(ROOT, new Set(["r1"]), "r1");
			POLICY.assertHoldsEveryPermission(ROOT, [{ action: "DELETE", resource: "DOC" }], new Set());
		}).not.toThrow();
	});

	it("refuses self-changes, SuperAdmin targets, held roles and permissions the actor lacks", () => {
		expect(
			outcomeOf(() => {
				POLICY.assertNotSelf(ADMIN, "admin");
			}),
		).toBeInstanceOf(Denied);
		expect(
			outcomeOf(() => {
				POLICY.assertCanManageAccount(ADMIN, { userId: "root", isSuperAdmin: true });
			}),
		).toBeInstanceOf(Denied);
		expect(
			outcomeOf(() => {
				POLICY.assertNotHoldingRole(ADMIN, new Set(["r1"]), "r1");
			}),
		).toBeInstanceOf(Denied);
		const pairs = [
			{ action: "READ", resource: "DOC" },
			{ action: "DELETE", resource: "DOC" },
		];
		expect(
			outcomeOf(() => {
				POLICY.assertHoldsEveryPermission(ADMIN, pairs, new Set(["READ:DOC"]));
			}),
		).toBeInstanceOf(Denied);
	});

	it("lets an actor change others, ordinary accounts, roles it doesn't hold and permissions it holds", () => {
		expect(() => {
			POLICY.assertNotSelf(ADMIN, "someone");
			POLICY.assertCanManageAccount(ADMIN, { userId: "someone", isSuperAdmin: false });
			POLICY.assertNotHoldingRole(ADMIN, new Set(["r1"]), "r2");
			POLICY.assertHoldsEveryPermission(ADMIN, [{ action: "READ", resource: "DOC" }], new Set(["READ:DOC"]));
		}).not.toThrow();
	});

	it("keys each permission pair once", () => {
		expect(
			distinctPermissionPairs([
				{ action: "READ", resource: "DOC" },
				{ action: "READ", resource: "DOC" },
				{ action: "UPDATE", resource: "DOC" },
			]),
		).toEqual([
			{ action: "READ", resource: "DOC" },
			{ action: "UPDATE", resource: "DOC" },
		]);
	});
});

describe("SeparationOfDutiesPolicy", () => {
	const rules: SeparationOfDutyRule[] = [{ roleA: "Approver", roleB: "Requester", reason: "no one approves their own request" }];
	const policy = new SeparationOfDutiesPolicy(rules, (violations: readonly string[]): Error => new Denied(violations.join("; ")));

	it("finds and refuses a conflicting pair, naming it", () => {
		expect(policy.violations(new Set(["Approver", "Requester"]))).toEqual(rules);
		expect(
			outcomeOf(() => {
				policy.assert(new Set(["Approver", "Requester"]));
			})?.message,
		).toBe('"Approver" conflicts with "Requester": no one approves their own request');
	});

	it("accepts roles that don't conflict, and other rules when given", () => {
		expect(
			outcomeOf(() => {
				policy.assert(new Set(["Approver"]));
			}),
		).toBeNull();
		expect(policy.violations(new Set(["Approver", "Requester"]), [])).toEqual([]);
		expect(
			outcomeOf(() => {
				policy.assert(new Set(["A", "B"]), [{ roleA: "A", roleB: "B", reason: "r" }]);
			}),
		).toBeInstanceOf(Denied);
	});
});

describe("assertProtectedRolesKeepAHolder", () => {
	const refuse = (roleName: string): Error => new Denied(`"${roleName}" must keep at least one active holder`);

	it("refuses removing a protected role's last holder, and allows it while another remains or the role wasn't removed", () => {
		const removing = (removed: readonly string[], activeHolders: number): Error | null =>
			outcomeOf(() => {
				assertProtectedRolesKeepAHolder(removed, [{ roleId: "r1", roleName: "Owner", activeHolders }], refuse);
			});

		expect(removing(["r1"], 0)?.message).toBe('"Owner" must keep at least one active holder');
		expect(removing(["r1"], 1)).toBeNull();
		expect(removing(["r2"], 0)).toBeNull();
	});
});

describe("resolvePermissionHolders", () => {
	it("puts SuperAdmins first, drops denied and inactive users, and lists each once", () => {
		expect(
			resolvePermissionHolders({
				roleHolders: ["u1", "u2", "u3"],
				directAllow: ["u4", "u1"],
				directDeny: ["u2", "root"],
				superAdmins: ["root"],
				activeUsers: ["root", "u1", "u2", "u4"],
			}),
		).toEqual(["root", "u1", "u4"]);
	});
});
