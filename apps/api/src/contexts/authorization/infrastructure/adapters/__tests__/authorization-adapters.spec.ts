import { Logger } from "@nestjs/common";
import {
	CapabilitySlugSchema,
	type AuthorizationDecision,
	type AuthorizationRequest,
	type AuthorizationResult,
	type CapabilitySlug,
	type CheckPermissionResponse,
	type UserPermissions,
} from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import { AuthorizationDeniedError } from "../../../../../platform/domain/errors/authorization-denied.error";
import { RequestContextService } from "../../../../../platform/infrastructure/context/request-context";
import { AssignDefaultRoleCommand } from "../../../application/commands/assign-default-role/assign-default-role.command";
import type { AuthorizationKernelPort } from "../../../application/ports/authorization-kernel.port";
import type { SubjectAuthorizationReadPort } from "../../../application/ports/subject-authorization-read.port";
import { AuthorizationAuditKernelService } from "../../kernel/authorization-audit-kernel.service";
import { authorizationEraser } from "../../personal-data/authorization-erasure";
import { AccountDefaultRoleAdapter } from "../account-default-role.adapter";
import { authorizationFlagFacts } from "../authorization-flag-facts";
import { AuthorizationPortAdapter } from "../authorization-port.adapter";
import { createAuthorizationTransactionalPorts } from "../authorization-transactional-ports";
import { PermissionReachAdapter } from "../permission-reach.adapter";
import { SuperAdminBypassAuditAdapter } from "../super-admin-bypass-audit.adapter";
import { UserGrantsReadAdapter } from "../user-grants-read.adapter";

const USER = "11111111-1111-4111-8111-111111111111";
const TENANT = "33333333-3333-4333-8333-333333333333";
const REQUEST = { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null };
const SEED = { correlationId: "corr-1", ip: "203.0.113.9", userAgent: "agent", edgeLocation: undefined };

function userActor(tenantId: string | null): ActorContext {
	return { kind: "user", userId: USER, sessionId: "s-1", tenantId, isSuperAdmin: true, accessScope: "tenant", impersonatorUserId: null, request: REQUEST };
}

/** A kernel that answers ALLOW for the listed `ACTION:RESOURCE` keys, recording each request it decided. */
class AllowListKernel implements AuthorizationKernelPort {
	public readonly requests: AuthorizationRequest[] = [];

	public constructor(private readonly allowed: readonly string[]) {}

	public can(request: AuthorizationRequest): Promise<AuthorizationDecision> {
		this.requests.push(request);
		return Promise.resolve(this.allowed.includes(`${request.action}:${request.resource}`) ? "ALLOW" : "DENY");
	}

	public authorize(): Promise<void> {
		return Promise.resolve();
	}

	public explain(request: AuthorizationRequest): Promise<AuthorizationResult> {
		return Promise.resolve({ decision: "DENY", request, evaluation: [], durationMs: 0 });
	}
}

const DETAILS: UserPermissions = {
	roles: [],
	permissions: [
		{ id: "p-1", action: "READ", resource: "ADMIN_DASHBOARD", description: null, group: null },
		{ id: "p-2", action: "NOPE", resource: "USER", description: null, group: null },
		{ id: "p-3", action: "READ", resource: "NOPE", description: null, group: null },
	],
};

function grantsReading(details: UserPermissions): SubjectAuthorizationReadPort {
	return {
		getUserPermissionDetails: (): Promise<UserPermissions> => Promise.resolve(details),
		getUserCapabilitySlugs: (): Promise<readonly CapabilitySlug[]> => Promise.resolve([CapabilitySlugSchema.parse("platform:user.read")]),
		getUserDirectPermissionIds: (): Promise<readonly string[]> => Promise.resolve(["p-1"]),
		checkPermissionWithGrants: (): Promise<CheckPermissionResponse> => Promise.resolve({ allowed: false, grants: [] }),
	};
}

describe("AuthorizationPortAdapter", () => {
	it("asks the kernel for a user, and denies an API key or an unknown action or resource", async () => {
		const kernel = new AllowListKernel(["READ:REWARD"]);
		const port = new AuthorizationPortAdapter(kernel);
		const check = { action: "READ", resource: "REWARD", resourceId: null };

		await expect(port.can(userActor(TENANT), { ...check, resourceId: "reward-1" })).resolves.toBe(true);
		await expect(port.can(userActor(null), check)).resolves.toBe(true);
		await expect(port.can({ kind: "api_key", apiKeyId: "k-1", tenantId: TENANT, locationId: null, terminalId: null, request: REQUEST }, check)).resolves.toBe(false);
		await expect(port.can(userActor(TENANT), { ...check, action: "NOPE" })).resolves.toBe(false);
		await expect(port.can(userActor(TENANT), { ...check, resource: "NOPE" })).resolves.toBe(false);
		expect(kernel.requests).toEqual([
			{ subject: { userId: USER, isSuperAdmin: true, tenantId: TENANT }, action: "READ", resource: "REWARD", resourceId: "reward-1" },
			{ subject: { userId: USER, isSuperAdmin: true }, action: "READ", resource: "REWARD" },
		]);
	});

	it("throws the denial when the actor may not", async () => {
		const port = new AuthorizationPortAdapter(new AllowListKernel(["READ:REWARD"]));

		await expect(port.assertAllowed(userActor(TENANT), { action: "READ", resource: "REWARD", resourceId: null })).resolves.toBeUndefined();
		await expect(port.assertAllowed(userActor(TENANT), { action: "DELETE", resource: "REWARD", resourceId: null })).rejects.toBeInstanceOf(AuthorizationDeniedError);
	});
});

describe("PermissionReachAdapter", () => {
	it("holds the known pairs the kernel allows globally", async () => {
		const kernel = new AllowListKernel(["READ:USER"]);

		const held = await new PermissionReachAdapter(kernel).heldGlobally(USER, [
			{ action: "READ", resource: "USER" },
			{ action: "DELETE", resource: "USER" },
			{ action: "NOPE", resource: "USER" },
			{ action: "READ", resource: "NOPE" },
		]);

		expect(held).toEqual(new Set(["READ:USER"]));
		expect(kernel.requests).toHaveLength(2);
	});
});

describe("authorizationFlagFacts", () => {
	it("reads the person's known permissions, and platform staff from the admin console permission", async () => {
		const facts = authorizationFlagFacts(grantsReading(DETAILS));
		const outsider = authorizationFlagFacts(grantsReading({ roles: [], permissions: [] }));

		await expect(facts.permissions?.(USER)).resolves.toEqual([{ action: "READ", resource: "ADMIN_DASHBOARD" }]);
		await expect(facts.platformStaff?.(USER)).resolves.toBe(true);
		await expect(outsider.platformStaff?.(USER)).resolves.toBe(false);
	});
});

describe("UserGrantsReadAdapter", () => {
	const prisma = new RecordingPrisma();
	const adapter = new UserGrantsReadAdapter(grantsReading(DETAILS), prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("reads a subject's grants through the read port", async () => {
		await expect(adapter.getUserPermissionDetails(USER)).resolves.toBe(DETAILS);
		await expect(adapter.getUserCapabilitySlugs(USER)).resolves.toEqual(["platform:user.read"]);
		await expect(adapter.getUserDirectPermissionIds(USER)).resolves.toEqual(["p-1"]);
	});

	it("reads a page of users' live roles in one query, and nothing for no users", async () => {
		prisma.answer("userRole.findMany", [
			{ userId: USER, role: { id: "r-1", name: "Admin", description: null } },
			{ userId: USER, role: { id: "r-2", name: "Support", description: "Helps" } },
			{ userId: TENANT, role: { id: "r-1", name: "Admin", description: null } },
		]);

		await expect(adapter.listRolesOfUsers([])).resolves.toEqual(new Map());
		const roles = await adapter.listRolesOfUsers([USER, TENANT]);

		expect(roles.get(USER)).toEqual([
			{ id: "r-1", name: "Admin", description: null },
			{ id: "r-2", name: "Support", description: "Helps" },
		]);
		expect(roles.get(TENANT)).toHaveLength(1);
		expect(prisma.callsTo("userRole.findMany")).toHaveLength(1);
	});
});

describe("SuperAdminBypassAuditAdapter", () => {
	it("records the bypass in the permission audit log", async () => {
		const prisma = new RecordingPrisma();

		await new SuperAdminBypassAuditAdapter(prisma.transactions(), new RequestContextService()).recordBypass(USER, "GET /admin/users");

		expect(prisma.argsOf("permissionAuditLog.create")).toMatchObject([
			{ data: { actorKind: "USER", actorId: USER, action: "SUPER_ADMIN_BYPASS", detail: "GET /admin/users" } },
		]);
	});
});

describe("AccountDefaultRoleAdapter", () => {
	it("assigns the default role as the request's anonymous actor, inside a request and outside one", async () => {
		const sent: AssignDefaultRoleCommand[] = [];
		const context = new RequestContextService();
		const adapter = new AccountDefaultRoleAdapter(
			{
				execute: (command: AssignDefaultRoleCommand): Promise<void> => {
					sent.push(command);
					return Promise.resolve();
				},
			},
			context,
		);

		await context.run(SEED, () => adapter.ensureDefaultRole(USER));
		await adapter.ensureDefaultRole(USER);
		const [inside, outside] = sent;

		expect(inside).toMatchObject({
			userId: USER,
			actor: { kind: "anonymous", tenantId: null, request: { requestId: "corr-1", ip: "203.0.113.9", userAgent: "agent", deviceLabel: null } },
		});
		expect(outside).toMatchObject({ userId: USER, actor: { kind: "anonymous", request: { ip: null, userAgent: null } } });
		expect(outside?.actor).not.toMatchObject({ request: { requestId: "corr-1" } });
	});
});

describe("authorization ports for other contexts", () => {
	it("binds the default-role assignment to the caller's transaction", () => {
		const ports = createAuthorizationTransactionalPorts(new RecordingPrisma().client);

		expect(ports.defaultRoleAssignment).toBeDefined();
	});
});

describe("authorizationEraser", () => {
	it("erases the account's platform roles and grants under the erasure operation", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("userRole.deleteMany", { count: 2 }).answer("userPermission.deleteMany", { count: 1 });

		const erased = await authorizationEraser(prisma.transactions()).erase({ userId: USER, email: "a@acme.test", actor: userActor(null) });

		expect(erased).toBe(3);
		expect(prisma.argsOf("userRole.deleteMany")).toEqual([{ where: { userId: USER } }]);
	});
});

describe("AuthorizationAuditKernelService", () => {
	const prisma = new RecordingPrisma();
	const audit = new AuthorizationAuditKernelService(prisma.client);
	const subject = { userId: USER, isSuperAdmin: false, tenantId: TENANT, locationId: "store-1" };

	function result(decision: AuthorizationDecision, action: string, resource: string): AuthorizationResult {
		return {
			decision,
			request: { subject, action, resource, resourceId: "r-1" },
			evaluation: [
				{ source: "policy", effect: "NO_MATCH", reason: "policy", details: { policyId: "pol-1" } },
				{ source: "policy", effect: "NO_MATCH", reason: "no id" },
				{ source: "acl", effect: "NO_MATCH", reason: "acl", details: { aclId: "acl-1" } },
				{ source: "acl", effect: "NO_MATCH", reason: "acl without id", details: { aclId: 7 } },
				{ source: "role", effect: decision, reason: "decided" },
			],
			durationMs: 4,
		};
	}

	beforeEach(() => {
		prisma.reset();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("audits denials, writes and sensitive reads — never an ordinary read", () => {
		expect(audit.shouldAudit(result("DENY", "READ", "REWARD"))).toBe(true);
		expect(audit.shouldAudit(result("ALLOW", "UPDATE", "REWARD"))).toBe(true);
		expect(audit.shouldAudit(result("ALLOW", "READ", "USER"))).toBe(true);
		expect(audit.shouldAudit(result("ALLOW", "LIST", "ROLE"))).toBe(true);
		expect(audit.shouldAudit(result("ALLOW", "READ", "REWARD"))).toBe(false);
		expect(audit.shouldAudit(result("ALLOW", "EXPORT", "USER"))).toBe(false);
	});

	it("records an audited decision with its policies, ACLs, decisive reason and request metadata", async () => {
		await audit.auditResult(result("ALLOW", "READ", "REWARD"));
		await audit.auditResult(result("DENY", "READ", "REWARD"), { ipAddress: "203.0.113.9", userAgent: "agent", requestId: "req-1" });
		await audit.auditResult({
			...result("DENY", "READ", "REWARD"),
			evaluation: [],
			request: { subject: { userId: USER, isSuperAdmin: false }, action: "READ", resource: "REWARD" },
		});

		expect(prisma.argsOf("authorizationAudit.create")).toMatchObject([
			{
				data: {
					actorId: USER,
					tenantId: TENANT,
					locationId: "store-1",
					resourceId: "r-1",
					decision: "DENY",
					reason: "decided",
					policyIds: ["pol-1"],
					aclIds: ["acl-1"],
					ipAddress: "203.0.113.9",
					userAgent: "agent",
					requestId: "req-1",
					durationMs: 4,
				},
			},
			{ data: { tenantId: null, locationId: null, resourceId: null, reason: null, policyIds: [], aclIds: [], ipAddress: null, userAgent: null, requestId: null } },
		]);
	});

	it("never fails the request when the audit row cannot be written", async () => {
		const error = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);
		prisma.rejectWith("authorizationAudit.create", new Error("db down"));

		await expect(audit.log({ action: "READ", resource: "USER", decision: "DENY" })).resolves.toBeUndefined();
		expect(error).toHaveBeenCalledWith("Failed to record authorization audit: db down");
		expect(prisma.argsOf("authorizationAudit.create")).toMatchObject([{ data: { actorId: null } }]);
	});
});
