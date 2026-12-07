import { SeparationOfDutiesPolicy } from "@kit/authorization";

import { SeparationOfDutyViolationError } from "../errors/authorization.errors";
import { ROLE_SEPARATION_OF_DUTY_RULES, type RoleSeparationOfDutyRule } from "../rbac-catalog";

/** This product's separation-of-duty rules, refused with its own error (`@kit/authorization`'s policy). */
const SEPARATION_OF_DUTIES: SeparationOfDutiesPolicy = new SeparationOfDutiesPolicy(
	ROLE_SEPARATION_OF_DUTY_RULES,
	(violations: readonly string[]): Error => new SeparationOfDutyViolationError(violations),
);

/**
 * Separation-of-duty rules violated by holding every role in `effectiveRoleNames` at once. The names are the user's
 * live, active roles (the set the kernel evaluates; roles are flat).
 */
export function findSeparationOfDutyViolations(
	effectiveRoleNames: ReadonlySet<string>,
	rules: readonly RoleSeparationOfDutyRule[] = ROLE_SEPARATION_OF_DUTY_RULES,
): RoleSeparationOfDutyRule[] {
	return SEPARATION_OF_DUTIES.violations(effectiveRoleNames, rules);
}

/** @throws SeparationOfDutyViolationError naming every violated rule. */
export function assertSeparationOfDuties(effectiveRoleNames: ReadonlySet<string>, rules: readonly RoleSeparationOfDutyRule[] = ROLE_SEPARATION_OF_DUTY_RULES): void {
	SEPARATION_OF_DUTIES.assert(effectiveRoleNames, rules);
}
