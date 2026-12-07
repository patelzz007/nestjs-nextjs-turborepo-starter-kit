import { EventEmitter } from "node:events";

import type { ClientConfig, Notification } from "pg";
import { describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { AsyncLocalCorrelationScope } from "@kit/core/node";
import { RequestContextService } from "../../context/request-context";
import { PgListenConnection, type PgListenClient } from "../pg-listen-connection";
import { RuntimeRoleCatalog } from "../runtime-role-proof";

const SEED = { correlationId: "corr-request", ip: undefined, userAgent: undefined, edgeLocation: undefined };

/** A `pg` client that never connects: it records what it was asked, and the test raises its events. */
class ScriptedListenClient extends EventEmitter implements PgListenClient {
	public readonly statements: string[] = [];
	public connected = false;
	public ended = false;

	public connect(): Promise<undefined> {
		this.connected = true;
		return Promise.resolve(undefined);
	}

	public query(text: string): Promise<object> {
		this.statements.push(text);
		return Promise.resolve({ rows: [] });
	}

	public end(): Promise<void> {
		this.ended = true;
		return Promise.resolve();
	}
}

describe("PgListenConnection", () => {
	it("opens its client as the named session, listens on a plain channel, and passes on notifications and closes", async () => {
		const client = new ScriptedListenClient();
		const configs: ClientConfig[] = [];
		const connection = new PgListenConnection("postgres://listen@db/app", "audit-trail-listener", (config: ClientConfig): PgListenClient => {
			configs.push(config);
			return client;
		});
		const heard: (readonly [string, string | null])[] = [];
		const closes: (Error | null)[] = [];
		connection.onNotification((channel: string, payload: string | null): void => void heard.push([channel, payload]));
		connection.onClose((error: Error | null): void => void closes.push(error));

		await connection.connect();
		await connection.listen("audit_trail");
		const withPayload: Notification = { processId: 1, channel: "audit_trail", payload: "row-1" };
		const withoutPayload: Notification = { processId: 1, channel: "audit_trail" };
		client.emit("notification", withPayload);
		client.emit("notification", withoutPayload);
		const lost = new Error("connection lost");
		client.emit("error", lost);
		client.emit("end");
		await connection.close();

		expect(configs).toStrictEqual([{ connectionString: "postgres://listen@db/app", application_name: "audit-trail-listener" }]);
		expect(client.connected).toBe(true);
		expect(client.statements).toStrictEqual(["LISTEN audit_trail"]);
		expect(heard).toStrictEqual([
			["audit_trail", "row-1"],
			["audit_trail", null],
		]);
		expect(closes).toStrictEqual([lost, null]);
		expect(client.ended).toBe(true);
	});

	it("refuses a channel that is not a plain identifier, before reaching the database", async () => {
		const connection = new PgListenConnection("postgres://listen@db/app", "audit-trail-listener");

		await expect(connection.listen("audit; DROP TABLE x")).rejects.toThrow("Not a channel name: audit; DROP TABLE x");
	});
});

describe("RuntimeRoleCatalog", () => {
	it("reads the role, every table's RLS flags and the B.1–B.4 facts, and reports what the catalog does not have as missing", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer(
			"$queryRaw",
			[{ rolsuper: false, rolbypassrls: true }],
			[{ relname: "Reward", relrowsecurity: true, relforcerowsecurity: false }],
			[{ origin: "app_runtime", reached: "postgres", rolsuper: true, rolbypassrls: true, owns_tables: true }],
			[{ relname: "Reward", owner: "app_runtime" }],
			[{ relname: "Reward", grantee: "app_erasure", privilege_type: "TRUNCATE" }],
			[
				{ relname: "Reward", restrictive: ["reward_tenant_boundary"] },
				{ relname: "WebhookEndpoint", restrictive: ["something_else"] },
			],
		);

		const facts = await new RuntimeRoleCatalog(prisma.client).read("app_runtime", ["Reward", "Ghost"]);

		expect(facts).toStrictEqual({
			role: { role: "app_runtime", exists: true, isSuperuser: false, bypassesRls: true },
			tables: [
				{ table: "Reward", exists: true, rlsEnabled: true, rlsForced: false },
				{ table: "Ghost", exists: false, rlsEnabled: false, rlsForced: false },
			],
			memberships: [{ role: "app_runtime", reached: "postgres", isSuperuser: true, bypassesRls: true, ownsTables: true }],
			ownedTables: [{ table: "Reward", owner: "app_runtime" }],
			unfilteredPrivileges: [{ table: "Reward", role: "app_erasure", privilege: "TRUNCATE" }],
			tenantBoundaries: [
				{ table: "Reward", present: true },
				{ table: "WebhookEndpoint", present: false },
			],
		});
		expect(prisma.callsTo("$queryRaw")).toHaveLength(6);
	});

	it("reports a role the catalog does not have as missing, and a clean catalog as no findings", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("$queryRaw", [], [], [], [], [], []);

		const facts = await new RuntimeRoleCatalog(prisma.client).read("app_runtime", []);

		expect(facts).toStrictEqual({
			role: { role: "app_runtime", exists: false, isSuperuser: false, bypassesRls: false },
			tables: [],
			memberships: [],
			ownedTables: [],
			unfilteredPrivileges: [],
			tenantBoundaries: [],
		});
	});
});

describe("AsyncLocalCorrelationScope over the request context", () => {
	// The scope's own rules are `@kit/core/node`'s suite; this proves the app's request context is a valid source.
	const requestContext = new RequestContextService();
	const scope = new AsyncLocalCorrelationScope(requestContext);

	it("reuses the request's correlation id inside a request", async () => {
		await expect(requestContext.run(SEED, () => scope.run(async (id: string): Promise<string> => Promise.resolve(id)))).resolves.toBe("corr-request");
	});
});

describe("RequestContextService.bindSupportAccessGrant", () => {
	it("records the support grant that stood in for a membership", () => {
		const requestContext = new RequestContextService();

		const grant = requestContext.run(SEED, (): string | undefined => {
			requestContext.bindSupportAccessGrant("grant-7");
			return requestContext.current()?.supportAccessGrantId;
		});

		expect(grant).toBe("grant-7");
	});
});
