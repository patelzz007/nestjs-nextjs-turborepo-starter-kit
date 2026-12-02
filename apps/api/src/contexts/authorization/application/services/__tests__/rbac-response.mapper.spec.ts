import { epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import type { PermissionState } from "../../../domain/aggregates/permission.aggregate";
import type { RoleState } from "../../../domain/aggregates/role.aggregate";
import { NOW } from "../../__tests__/fakes/authorization.fakes";
import { toAdminPermissionResponse, toRoleResponse } from "../rbac-response.mapper";

const DELETED_AT = epochMs(NOW + 1);

const PERMISSION: PermissionState = {
	id: "0193f2c4-0000-7000-8000-0000000a0001",
	action: "READ",
	resource: "USER",
	scope: "GLOBAL",
	description: null,
	group: null,
	isSystem: false,
	isDeleted: false,
	deletedAt: null,
	createdAt: NOW,
	updatedAt: NOW,
};

const ROLE: RoleState = {
	id: "0193f2c4-0000-7000-8000-0000000b0001",
	name: "Viewer",
	description: null,
	isActive: true,
	isSystem: false,
	isDeleted: false,
	deletedAt: null,
	createdAt: NOW,
	updatedAt: NOW,
};

describe("RBAC response mappers", () => {
	it("maps a live permission and role with no deletion time", () => {
		expect(toAdminPermissionResponse(PERMISSION)).toMatchObject({ id: PERMISSION.id, isDeleted: false, deletedAt: null });
		expect(toRoleResponse(ROLE)).toMatchObject({ id: ROLE.id, isDeleted: false, deletedAt: null });
	});

	it("carries a soft-deleted permission's and role's deletion time", () => {
		expect(toAdminPermissionResponse({ ...PERMISSION, isDeleted: true, deletedAt: DELETED_AT })).toMatchObject({ isDeleted: true, deletedAt: DELETED_AT });
		expect(toRoleResponse({ ...ROLE, isDeleted: true, deletedAt: DELETED_AT })).toMatchObject({ isDeleted: true, deletedAt: DELETED_AT });
	});
});
