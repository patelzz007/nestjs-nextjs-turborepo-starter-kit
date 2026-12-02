import { getPermissionDefinitions, toPlatformCapabilitySlug } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { MERCHANT_CAPABILITY_CATALOG } from "../merchant-capability-catalog";
import { convergePlatformCapabilities } from "../platform-capability-rows";
import { createReferenceDataSyncService, systemOperationRunner } from "../reference-data.composition";
import {
	createReferenceDataSections,
	MerchantCapabilitySection,
	OwnerRoleCopiesSection,
	PermissionCatalogSection,
	PlatformCapabilitySection,
	RolePermissionMatrixSection,
	SystemRoleSection,
} from "../reference-data.sections";
import { ReferenceDataSyncService } from "../reference-data-sync.service";
import { SYSTEM_ROLE_CATALOG } from "../system-role-catalog";
import { formatReferenceDataReport } from "../sync-reference-data.report";

type Row = Readonly<Record<string, string | number | boolean | null>>;
type Mutation = (row: Row) => Row;

/** Applies `mutations` to the leading rows (one each, in order) and leaves the rest as they are. */
function varied(rows: readonly Row[], mutations: readonly Mutation[]): readonly Row[] {
	return rows.map((row: Row, index: number): Row => {
		const mutate = mutations.at(index);
		return mutate === undefined ? row : mutate(row);
	});
}

/** A mutation that sets one column: the row drifted from the catalog in that column alone. */
function drifted(column: string, value: string | number | boolean): Mutation {
	return (row: Row): Row => ({ ...row, [column]: value });
}

/** A mutation that flips the system flag. */
function flippedSystemFlag(row: Row): Row {
	return { ...row, isSystem: row.isSystem !== true };
}

/** Drops the first row: it is missing from the database. */
function withoutFirst(rows: readonly Row[]): readonly Row[] {
	const [, ...rest] = rows;
	return rest;
}

const DEFINITIONS = getPermissionDefinitions();

/** One permission row per definition of the code's registry. */
const PERMISSION_ROWS: readonly Row[] = DEFINITIONS.map((definition, index: number): Row => ({
	id: `p-${String(index)}`,
	action: definition.action,
	resource: definition.resource,
	scope: definition.scope ?? "GLOBAL",
	description: definition.description,
	group: definition.group,
	isSystem: definition.isSystem ?? false,
}));

describe("PermissionCatalogSection", () => {
	const prisma = new RecordingPrisma();

	beforeEach(() => {
		prisma.reset();
	});

	it("creates the whole catalog in an empty database", async () => {
		await expect(new PermissionCatalogSection().sync(prisma.client)).resolves.toEqual({ created: DEFINITIONS.length, updated: 0, restored: 0, retired: 0 });
		expect(prisma.callsTo("permission.createMany")).toHaveLength(1);
	});

	it("corrects a row whose description, group or system flag drifted, and writes nothing else", async () => {
		prisma.answer("permission.findMany", varied(PERMISSION_ROWS, [drifted("description", "old"), drifted("group", "old"), flippedSystemFlag]));

		await expect(new PermissionCatalogSection().sync(prisma.client)).resolves.toEqual({ created: 0, updated: 3, restored: 0, retired: 0 });
		expect(prisma.callsTo("permission.createMany")).toEqual([]);
	});
});

const ROLE_ROWS: readonly Row[] = SYSTEM_ROLE_CATALOG.map((definition): Row => ({
	id: `r-${definition.name}`,
	name: definition.name,
	description: definition.description,
	isDeleted: false,
	isSystem: true,
	kind: definition.template === undefined ? "PLATFORM" : "TEMPLATE",
	templateKey: definition.template ?? null,
}));

describe("SystemRoleSection", () => {
	const prisma = new RecordingPrisma();

	beforeEach(() => {
		prisma.reset();
	});

	it("creates a missing role, restores a deleted one and corrects each drifted field", async () => {
		prisma.answer(
			"role.findMany",
			varied(withoutFirst(ROLE_ROWS), [
				drifted("isDeleted", true),
				drifted("description", "old"),
				drifted("isSystem", false),
				drifted("kind", "TENANT"),
				drifted("templateKey", "OWNER"),
			]),
		);

		await expect(new SystemRoleSection().sync(prisma.client)).resolves.toEqual({ created: 1, updated: 4, restored: 1, retired: 0 });
		expect(prisma.argsOf("role.create")).toMatchObject([{ data: { name: "SuperAdmin", isSystem: true, kind: "PLATFORM", templateKey: null } }]);
	});
});

describe("RolePermissionMatrixSection", () => {
	const prisma = new RecordingPrisma();

	beforeEach(() => {
		prisma.reset();
	});

	it("writes nothing without system roles", async () => {
		await expect(new RolePermissionMatrixSection().sync(prisma.client)).resolves.toEqual({ created: 0, updated: 0, restored: 0, retired: 0 });
		expect(prisma.operations()).not.toContain("rolePermission.updateMany");
	});

	it("adds missing grants, restores withdrawn ones, retires ones the role no longer has, and leaves operator permissions alone", async () => {
		const operatorPermission: Row = { id: "op", action: "READ", resource: "OPERATOR_THING", scope: "GLOBAL" };
		prisma
			.answer("role.findMany", [
				{ id: "super", name: "SuperAdmin" },
				{ id: "custom", name: "Custom" },
			])
			.answer("permission.findMany", [...PERMISSION_ROWS, operatorPermission])
			.answer("rolePermission.findMany", [
				{ id: "g-restore", roleId: "super", permissionId: "p-0", isDeleted: true },
				{ id: "g-keep", roleId: "super", permissionId: "p-1", isDeleted: false },
				{ id: "g-operator", roleId: "super", permissionId: "op", isDeleted: false },
				{ id: "g-retire", roleId: "custom", permissionId: "p-2", isDeleted: false },
				{ id: "g-retired", roleId: "custom", permissionId: "p-3", isDeleted: true },
			]);

		await expect(new RolePermissionMatrixSection().sync(prisma.client)).resolves.toEqual({ created: DEFINITIONS.length - 2, updated: 0, restored: 1, retired: 1 });
		expect(prisma.argsOf("rolePermission.updateMany")).toMatchObject([
			{ where: { id: { in: ["g-restore"] } }, data: { isDeleted: false } },
			{ where: { id: { in: ["g-retire"] } }, data: { isDeleted: true } },
		]);
	});
});

describe("OwnerRoleCopiesSection", () => {
	const prisma = new RecordingPrisma();

	beforeEach(() => {
		prisma.reset();
	});

	it("changes nothing without an Owner template, nor without tenant Owner roles", async () => {
		await expect(new OwnerRoleCopiesSection().sync(prisma.client)).resolves.toEqual({ created: 0, updated: 0, restored: 0, retired: 0 });
		prisma.answer("role.findFirst", { id: "template", rolePermissions: [{ permissionId: "p-1" }] });

		await expect(new OwnerRoleCopiesSection().sync(prisma.client)).resolves.toEqual({ created: 0, updated: 0, restored: 0, retired: 0 });
		expect(prisma.operations()).not.toContain("rolePermission.createMany");
	});

	it("keeps every tenant Owner equal to the template", async () => {
		prisma
			.answer("role.findFirst", { id: "template", rolePermissions: [{ permissionId: "p-1" }, { permissionId: "p-2" }, { permissionId: "p-5" }] })
			.answer("role.findMany", [{ id: "owner" }])
			.answer("rolePermission.findMany", [
				{ id: "g-restore", roleId: "owner", permissionId: "p-1", isDeleted: true },
				{ id: "g-keep", roleId: "owner", permissionId: "p-5", isDeleted: false },
				{ id: "g-retire", roleId: "owner", permissionId: "p-3", isDeleted: false },
				{ id: "g-retired", roleId: "owner", permissionId: "p-4", isDeleted: true },
			]);

		await expect(new OwnerRoleCopiesSection().sync(prisma.client)).resolves.toEqual({ created: 1, updated: 0, restored: 1, retired: 1 });
		expect(prisma.argsOf("rolePermission.createMany")).toEqual([{ data: [{ roleId: "owner", permissionId: "p-2" }] }]);
	});
});

const CAPABILITY_ROWS: readonly Row[] = MERCHANT_CAPABILITY_CATALOG.map((entry): Row => ({
	id: `c-${entry.slug}`,
	slug: entry.slug,
	scope: "MERCHANT",
	label: entry.label,
	description: entry.description,
	groupName: entry.groupName,
	sortOrder: entry.sortOrder,
	isSystem: true,
}));

describe("MerchantCapabilitySection", () => {
	const prisma = new RecordingPrisma();

	beforeEach(() => {
		prisma.reset();
	});

	it("creates a missing capability and corrects each drifted field", async () => {
		prisma.answer(
			"capabilityDefinition.findMany",
			varied(withoutFirst(CAPABILITY_ROWS), [
				drifted("scope", "PLATFORM"),
				drifted("label", "old"),
				drifted("description", "old"),
				drifted("groupName", "old"),
				drifted("sortOrder", -1),
				drifted("isSystem", false),
			]),
		);

		await expect(new MerchantCapabilitySection().sync(prisma.client)).resolves.toEqual({ created: 1, updated: 6, restored: 0, retired: 0 });
	});
});

/** A GLOBAL permission row with the PLATFORM capability slug it derives. */
interface SluggedPermission {
	readonly slug: string;
	readonly id: string;
	readonly action: string;
	readonly resource: string;
	readonly scope: string;
	readonly description: string | null;
	readonly group: string | null;
	readonly isSystem: boolean;
}

/** The first permission definition of each distinct action × resource, as GLOBAL permission rows. */
const SLUGGED_PERMISSIONS: readonly SluggedPermission[] = DEFINITIONS.map((definition, index: number): SluggedPermission => ({
	slug: toPlatformCapabilitySlug(definition.action, definition.resource),
	id: `p-${String(index)}`,
	action: definition.action,
	resource: definition.resource,
	scope: "GLOBAL",
	description: definition.description,
	group: definition.group,
	isSystem: false,
})).filter((permission, index, all): boolean => all.findIndex((other) => other.slug === permission.slug) === index);

function capabilityOf(permission: SluggedPermission): Row {
	const label = permission.description ?? `${permission.action} ${permission.resource}`;
	return {
		id: `c-${permission.slug}`,
		slug: permission.slug,
		scope: "PLATFORM",
		label,
		description: permission.description,
		groupName: permission.group,
		isSystem: permission.isSystem,
		permissionId: permission.id,
	};
}

describe("PLATFORM capability convergence", () => {
	const prisma = new RecordingPrisma();

	beforeEach(() => {
		prisma.reset();
	});

	it("derives one capability per action × resource, skipping unknown and repeated pairs, and labels an undescribed one by its pair", async () => {
		const [first, second] = SLUGGED_PERMISSIONS;
		prisma.answer("permission.findMany", [
			{ ...first, description: null },
			{ ...first, id: "tenant-scoped", scope: "TENANT" },
			{ ...second, action: "NOPE" },
			{ ...second, resource: "NOPE" },
		]);

		await expect(convergePlatformCapabilities(prisma.client)).resolves.toEqual({ created: 1, updated: 0 });
		expect(prisma.argsOf("capabilityDefinition.create")).toMatchObject([{ data: { label: `${String(first?.action)} ${String(first?.resource)}`, description: null } }]);
	});

	it("creates a missing capability and corrects each drifted field", async () => {
		prisma
			.answer("permission.findMany", SLUGGED_PERMISSIONS)
			.answer(
				"capabilityDefinition.findMany",
				varied(withoutFirst(SLUGGED_PERMISSIONS.map(capabilityOf)), [
					drifted("scope", "MERCHANT"),
					drifted("label", "old"),
					drifted("description", "old"),
					drifted("groupName", "old"),
					drifted("isSystem", true),
					drifted("permissionId", "other"),
				]),
			);

		await expect(convergePlatformCapabilities(prisma.client)).resolves.toEqual({ created: 1, updated: 6 });
	});

	it("narrows the reference-data section to the code's registry", async () => {
		prisma.answer("permission.findMany", [{ id: "op", action: "READ", resource: "USER", scope: "OPERATOR", description: "x", group: null, isSystem: false }]);

		await expect(new PlatformCapabilitySection().sync(prisma.client)).resolves.toEqual({ created: 0, updated: 0, restored: 0, retired: 0 });
	});
});

describe("reference data composition", () => {
	it("lists every section in dependency order", () => {
		expect(createReferenceDataSections().map((section) => section.name)).toEqual([
			"permissions",
			"system-roles",
			"role-permissions",
			"owner-role-copies",
			"platform-capabilities",
			"merchant-capabilities",
		]);
	});

	it("runs each section under the reference-data system operation", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("permission.count", 7);

		await expect(systemOperationRunner(prisma.transactions())(async (tx) => tx.permission.count())).resolves.toBe(7);
		expect(prisma.sqlOf("$executeRaw").join(" ")).toContain("set_config");
	});

	it("syncs an empty database section by section, auditing each change", async () => {
		const prisma = new RecordingPrisma();
		const service = createReferenceDataSyncService(systemOperationRunner(prisma.transactions()));

		const report = await service.sync();

		expect(service).toBeInstanceOf(ReferenceDataSyncService);
		expect(report.totalChanges).toBeGreaterThan(0);
		expect(prisma.operations()).toContain("permissionAuditLog.create");
	});

	it("reports each section, and a verdict for a run that wrote nothing or something", () => {
		const unchanged = { created: 0, updated: 0, restored: 0, retired: 0 };

		expect(formatReferenceDataReport({ sections: [{ section: "permissions", change: unchanged }], totalChanges: 0 })).toBe(
			[
				"Reference data sync",
				"  permissions            created 0, updated 0, restored 0, retired 0 (already up to date)",
				"Reference data already matches the catalog: nothing was written.",
			].join("\n"),
		);
		expect(formatReferenceDataReport({ sections: [{ section: "permissions", change: { ...unchanged, created: 2 } }], totalChanges: 2 })).toContain(
			"Reference data synced: 2 change(s) written and audited.",
		);
	});
});
