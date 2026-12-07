import { describe, expect, it } from "vitest";
import { z } from "zod";

import { MissingTenantContextError } from "../missing-tenant-context.error";
import { defineRlsContext, rlsSessionVariables, type RlsContextModel, type SystemOperationRegistry } from "../rls-context";

/** A product's allowlist, as small as a test needs: one operation per role. */
const OperationSchema = z.enum(["outbox.publish", "tenant.enumerate"]);
type Operation = z.output<typeof OperationSchema>;
type Role = "app_runtime" | "app_enumerator";

const REGISTRY: SystemOperationRegistry<Operation, Role> = {
	defaultRole: "app_runtime",
	parse: (name: string): Operation => OperationSchema.parse(name),
	roleOf: (operation: Operation): Role => (operation === "tenant.enumerate" ? "app_enumerator" : "app_runtime"),
};

const RLS: RlsContextModel<Operation, Role> = defineRlsContext(REGISTRY);

describe("defineRlsContext", () => {
	it("fails closed outside any scope: no bypass, no user, no tenant, the default role", () => {
		expect(RLS.currentOrUnscoped()).toEqual({
			kind: "anonymous",
			userId: null,
			bypass: false,
			tenantId: null,
			requireExplicitContext: false,
			systemOperation: null,
			role: "app_runtime",
		});
		expect(() => RLS.current()).toThrow(MissingTenantContextError);
	});

	it("returns the open scope when one exists", () => {
		const scope = RLS.user("user-1", "org-a", true);

		RLS.storage.run(scope, () => {
			expect(RLS.current()).toBe(scope);
			expect(RLS.currentOrUnscoped()).toBe(scope);
		});
	});

	it("grants bypass only to allowlisted operations, with the operation's role and acting user", () => {
		expect(RLS.system("outbox.publish")).toEqual({
			kind: "system",
			userId: null,
			bypass: true,
			tenantId: null,
			requireExplicitContext: false,
			systemOperation: "outbox.publish",
			role: "app_runtime",
		});
		expect(RLS.system("tenant.enumerate", "user-1", "org-a")).toMatchObject({ userId: "user-1", tenantId: "org-a", role: "app_enumerator" });
	});

	it("re-validates an operation name that arrives untyped", () => {
		const configured: string = ["anything", "goes"].join(".");
		const parsed = OperationSchema.safeParse(configured);

		expect(parsed.success).toBe(false);
		expect(() => REGISTRY.parse(configured)).toThrow();
	});

	it("makes a verified API key a machine principal of its own tenant (and location): no user, no bypass", () => {
		expect(RLS.apiKey("key-1", "org-a", "store-1")).toEqual({
			kind: "api_key",
			apiKeyId: "key-1",
			tenantId: "org-a",
			apiKeyLocationId: "store-1",
			userId: null,
			bypass: false,
			requireExplicitContext: false,
			systemOperation: null,
			role: "app_runtime",
		});
	});

	it("runs background work inside a named system scope, and leaves it when the work ends", async () => {
		const observed = await RLS.runWithSystem("outbox.publish", async () => {
			await Promise.resolve();
			return RLS.currentOrUnscoped();
		});

		expect(observed).toMatchObject({ bypass: true, systemOperation: "outbox.publish" });
		expect(RLS.currentOrUnscoped().bypass).toBe(false);
	});
});

describe("rlsSessionVariables", () => {
	it("encodes a missing user, tenant or key as '' only at the SQL session-variable layer", () => {
		expect(rlsSessionVariables(RLS.anonymous(null))).toEqual({
			role: "app_runtime",
			currentUserId: "",
			currentTenantId: "",
			rlsBypass: "false",
			systemOperation: "",
			currentApiKeyId: "",
			currentApiKeyLocationId: "",
		});
		expect(rlsSessionVariables(RLS.system("tenant.enumerate"))).toEqual({
			role: "app_enumerator",
			currentUserId: "",
			currentTenantId: "",
			rlsBypass: "true",
			systemOperation: "tenant.enumerate",
			currentApiKeyId: "",
			currentApiKeyLocationId: "",
		});
		expect(rlsSessionVariables(RLS.user("user-1", "org-a", true))).toMatchObject({ currentUserId: "user-1", currentTenantId: "org-a", rlsBypass: "false" });
	});

	it("carries an API key and its location, and '' for a tenant-wide key", () => {
		expect(rlsSessionVariables(RLS.apiKey("key-1", "org-a", "store-1"))).toMatchObject({
			currentTenantId: "org-a",
			currentApiKeyId: "key-1",
			currentApiKeyLocationId: "store-1",
		});
		expect(rlsSessionVariables(RLS.apiKey("key-2", "org-a", null)).currentApiKeyLocationId).toBe("");
	});
});

describe("MissingTenantContextError", () => {
	it("names the missing scope, or the caller's own message", () => {
		expect(new MissingTenantContextError().message).toContain("explicit tenant or system operation context");
		expect(new MissingTenantContextError("custom").message).toBe("custom");
		expect(new MissingTenantContextError().name).toBe("MissingTenantContextError");
	});
});
