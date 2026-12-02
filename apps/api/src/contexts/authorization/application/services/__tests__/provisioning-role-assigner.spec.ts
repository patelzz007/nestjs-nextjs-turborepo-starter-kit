import { beforeEach, describe, expect, it } from "vitest";

import { PlatformRoleNotConfiguredError, RbacTargetUserNotFoundError } from "../../../domain/errors/authorization.errors";
import { DEFAULT_CONSUMER_ROLE_NAME } from "../../../domain/rbac-catalog";
import { InMemoryAuthorizationStore } from "../../__tests__/fakes/authorization.fakes";
import { ProvisioningRoleAssigner } from "../provisioning-role-assigner";

const USER_ID = "user-1";
const CONSUMER_ROLE_ID = "role-consumer";
const SUPPORT_ROLE_ID = "role-support";
const BOOTSTRAP_OPERATION = "auth.superadmin.bootstrap";

let store: InMemoryAuthorizationStore;
let assigner: ProvisioningRoleAssigner;

beforeEach(() => {
	store = new InMemoryAuthorizationStore();
	store.rbac.seedRole({ id: CONSUMER_ROLE_ID, name: DEFAULT_CONSUMER_ROLE_NAME });
	store.rbac.seedRole({ id: SUPPORT_ROLE_ID, name: "Support" });
	store.rbac.seedUser(USER_ID);
	assigner = new ProvisioningRoleAssigner(store.scope);
});

describe("ProvisioningRoleAssigner", () => {
	it("attaches the default role to a new account, audited as the account's own provisioning", async () => {
		await assigner.assignDefaultRole(USER_ID);

		expect(store.rbac.users.get(USER_ID)?.roleIds).toStrictEqual([CONSUMER_ROLE_ID]);
		expect(store.permissionAudit.entries).toStrictEqual([
			{ action: "ROLE_ASSIGNED_AT_PROVISIONING", actor: { kind: "USER", userId: USER_ID }, targetUserId: USER_ID, targetRoleId: CONSUMER_ROLE_ID },
		]);
		expect(store.identitySessions.revocations).toStrictEqual([]);
	});

	it("refuses a default role the catalog lacks, and an account that doesn't exist", async () => {
		await expect(assigner.assignDefaultRole("nobody")).rejects.toBeInstanceOf(RbacTargetUserNotFoundError);

		store.rbac.roles.delete(CONSUMER_ROLE_ID);
		await expect(assigner.assignDefaultRole(USER_ID)).rejects.toBeInstanceOf(PlatformRoleNotConfiguredError);
	});

	it("attaches a named platform role under a system operation, writing the preceding audit actions first", async () => {
		await expect(
			assigner.assignPlatformRole({
				userId: USER_ID,
				roleName: "Support",
				operation: BOOTSTRAP_OPERATION,
				detail: '{"ranBy":"deploy"}',
				precedingAuditActions: ["SUPER_ADMIN_BOOTSTRAPPED"],
			}),
		).resolves.toStrictEqual({ kind: "assigned", roleId: SUPPORT_ROLE_ID });

		expect(store.permissionAudit.entries.map((entry) => [entry.action, entry.actor])).toStrictEqual([
			["SUPER_ADMIN_BOOTSTRAPPED", { kind: "SYSTEM_OPERATION", operation: BOOTSTRAP_OPERATION }],
			["ROLE_ASSIGNED_AT_PROVISIONING", { kind: "SYSTEM_OPERATION", operation: BOOTSTRAP_OPERATION }],
		]);
	});

	it("answers a platform role the catalog lacks as missing, writing nothing", async () => {
		await expect(
			assigner.assignPlatformRole({ userId: USER_ID, roleName: "Nonexistent", operation: BOOTSTRAP_OPERATION, detail: "{}", precedingAuditActions: [] }),
		).resolves.toStrictEqual({ kind: "role_missing" });
		expect(store.permissionAudit.entries).toStrictEqual([]);
	});

	it("finds a live platform role's id by name, or none", async () => {
		await expect(assigner.findPlatformRoleId("Support")).resolves.toBe(SUPPORT_ROLE_ID);
		await expect(assigner.findPlatformRoleId("Nonexistent")).resolves.toBeNull();
	});
});
