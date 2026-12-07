import { describe, expect, it } from "vitest";

import { epochMs, type EpochMs } from "@kit/core/contracts";

import { isLiveAt, permissionKeyOf, permissionSatisfies, type AccessFacts, type AccessRequest, type ActiveGrant } from "../access-model";
import { AccessDecider, GrantAllowPath, OwnershipAllowPath, RoleAllowPath, ShareAllowPath, type AllowPath, type RecordOwnership } from "../allow-paths";
import { StoreScope } from "../store-scope";

type Resource = "DOC" | "NOTE";
type Action = "READ" | "UPDATE" | "DELETE";
type Level = "VIEW" | "EDIT";
type Facts = AccessFacts<Resource, Action, Level>;
type Request = AccessRequest<Resource, Action>;

const NOW: EpochMs = epochMs(1_800_000_000_000);
const LATER: EpochMs = epochMs(1_800_000_000_001);
const EARLIER: EpochMs = epochMs(1_799_999_999_999);

const NOTHING: Facts = { rolePermissions: [], stores: StoreScope.all(), grants: [], shares: [] };

/** Docs are owned by `alice`; notes have no owner. */
const OWNERSHIP: RecordOwnership<Resource> = {
	ownerOf: (resource: Resource, resourceId: string): Promise<string | null> => Promise.resolve(resource === "DOC" && resourceId === "doc-1" ? "alice" : null),
};

const decider = new AccessDecider<Resource, Action, Level>([
	new RoleAllowPath(),
	new GrantAllowPath(),
	new ShareAllowPath<Resource, Action, Level>({ VIEW: ["READ"], EDIT: ["READ", "UPDATE"] }),
	new OwnershipAllowPath<Resource, Action, Level>(OWNERSHIP, ["READ", "UPDATE"]),
]);

/** A request by `alice` for `action` on doc-1 (at the given store). */
function onDoc(action: Action, locationId?: string): Request {
	return { userId: "alice", permission: { resource: "DOC", action }, target: { resource: "DOC", resourceId: "doc-1", ...(locationId === undefined ? {} : { locationId }) } };
}

describe("AccessDecider", () => {
	it("denies by default", async () => {
		await expect(decider.decide({ userId: "bob", permission: { resource: "NOTE", action: "READ" } }, NOTHING, NOW)).resolves.toEqual({ allowed: false, path: null });
	});

	it("allows by role inside the member's stores only", async () => {
		const facts: Facts = { ...NOTHING, rolePermissions: [{ resource: "DOC", action: "DELETE" }], stores: StoreScope.of(["loc-1"]) };

		await expect(decider.decide(onDoc("DELETE", "loc-1"), facts, NOW)).resolves.toEqual({ allowed: true, path: "role" });
		await expect(decider.decide(onDoc("DELETE", "loc-2"), facts, NOW)).resolves.toEqual({ allowed: false, path: null });
	});

	it("allows by a live grant, limited to its store and the member's stores; never a store grant on a store-less record", async () => {
		const grant: ActiveGrant<Resource, Action> = { permission: { resource: "DOC", action: "DELETE" }, locationId: "loc-1", expiresAt: LATER };
		const facts: Facts = { ...NOTHING, stores: StoreScope.of(["loc-1", "loc-2"]), grants: [grant] };

		await expect(decider.decide(onDoc("DELETE", "loc-1"), facts, NOW)).resolves.toEqual({ allowed: true, path: "grant" });
		await expect(decider.decide(onDoc("DELETE", "loc-2"), facts, NOW)).resolves.toMatchObject({ allowed: false });
		await expect(decider.decide(onDoc("DELETE"), facts, NOW)).resolves.toMatchObject({ allowed: false });
		await expect(decider.decide(onDoc("DELETE", "loc-1"), facts, LATER)).resolves.toMatchObject({ allowed: false });
		const tenantWide: Facts = { ...facts, grants: [{ ...grant, locationId: null, expiresAt: null }] };
		await expect(decider.decide(onDoc("DELETE"), tenantWide, NOW)).resolves.toEqual({ allowed: true, path: "grant" });
		await expect(decider.decide(onDoc("DELETE", "loc-9"), tenantWide, NOW)).resolves.toMatchObject({ allowed: false });
	});

	it("allows a share's actions on that record only, while it lives", async () => {
		const facts: Facts = { ...NOTHING, shares: [{ resource: "NOTE", resourceId: "note-1", level: "VIEW", expiresAt: LATER }] };
		const read: Request = { userId: "bob", permission: { resource: "NOTE", action: "READ" }, target: { resource: "NOTE", resourceId: "note-1" } };

		await expect(decider.decide(read, facts, NOW)).resolves.toEqual({ allowed: true, path: "share" });
		await expect(decider.decide({ ...read, permission: { resource: "NOTE", action: "UPDATE" } }, facts, NOW)).resolves.toMatchObject({ allowed: false });
		await expect(decider.decide({ ...read, target: { resource: "NOTE", resourceId: "note-2" } }, facts, NOW)).resolves.toMatchObject({ allowed: false });
		await expect(decider.decide({ ...read, target: { resource: "DOC", resourceId: "note-1" } }, facts, NOW)).resolves.toMatchObject({ allowed: false });
		await expect(decider.decide({ ...read, target: { resource: "NOTE" } }, facts, NOW)).resolves.toMatchObject({ allowed: false });
		await expect(decider.decide(read, facts, LATER)).resolves.toMatchObject({ allowed: false });
		const otherResource: Facts = { ...NOTHING, shares: [{ resource: "DOC", resourceId: "note-1", level: "EDIT", expiresAt: null }] };
		await expect(decider.decide(read, otherResource, NOW)).resolves.toMatchObject({ allowed: false });
	});

	it("allows the owner to read and update that record — never delete, never another record or resource", async () => {
		await expect(decider.decide(onDoc("UPDATE"), NOTHING, NOW)).resolves.toEqual({ allowed: true, path: "ownership" });
		await expect(decider.decide(onDoc("DELETE"), NOTHING, NOW)).resolves.toMatchObject({ allowed: false });
		await expect(decider.decide({ ...onDoc("READ"), userId: "bob" }, NOTHING, NOW)).resolves.toMatchObject({ allowed: false });
		await expect(decider.decide({ ...onDoc("READ"), target: { resource: "DOC" } }, NOTHING, NOW)).resolves.toMatchObject({ allowed: false });
		await expect(decider.decide({ ...onDoc("READ"), target: { resource: "NOTE", resourceId: "doc-1" } }, NOTHING, NOW)).resolves.toMatchObject({ allowed: false });
	});

	it("tries the paths in order and names the first that allows", async () => {
		const always: AllowPath<Resource, Action, Level> = { name: "share", allows: (): Promise<boolean> => Promise.resolve(true) };
		const facts: Facts = { ...NOTHING, rolePermissions: [{ resource: "DOC", action: "READ" }] };

		await expect(new AccessDecider([always, new RoleAllowPath<Resource, Action, Level>()]).decide(onDoc("READ"), facts, NOW)).resolves.toEqual({
			allowed: true,
			path: "share",
		});
	});
});

describe("StoreScope", () => {
	it("covers store-less records always, every store for all(), and only its stores otherwise", () => {
		expect(StoreScope.of([]).covers(undefined)).toBe(true);
		expect(StoreScope.all().covers("loc-9")).toBe(true);
		expect(StoreScope.of(["loc-1"]).covers("loc-1")).toBe(true);
		expect(StoreScope.of(["loc-1"]).covers("loc-2")).toBe(false);
	});

	it("includes another scope only when it reaches every store of it", () => {
		expect(StoreScope.all().includes(StoreScope.all())).toBe(true);
		expect(StoreScope.of(["a", "b"]).includes(StoreScope.of(["a"]))).toBe(true);
		expect(StoreScope.of(["a"]).includes(StoreScope.of(["a", "b"]))).toBe(false);
		expect(StoreScope.of(["a"]).includes(StoreScope.all())).toBe(false);
	});
});

describe("permission helpers", () => {
	it("compares and keys permissions, and decides liveness at the boundary", () => {
		expect(permissionSatisfies({ resource: "DOC", action: "READ" }, { resource: "DOC", action: "READ" })).toBe(true);
		expect(permissionSatisfies({ resource: "DOC", action: "READ" }, { resource: "DOC", action: "UPDATE" })).toBe(false);
		expect(permissionKeyOf({ action: "READ", resource: "DOC" })).toBe("READ:DOC");
		expect([isLiveAt(null, NOW), isLiveAt(LATER, NOW), isLiveAt(NOW, NOW), isLiveAt(EARLIER, NOW)]).toEqual([true, true, false, false]);
	});
});
