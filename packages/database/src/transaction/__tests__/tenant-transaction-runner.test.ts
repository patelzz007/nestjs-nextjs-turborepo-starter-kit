import { describe, expect, it } from "vitest";
import { z } from "zod";

import { MissingTenantContextError } from "../../rls/missing-tenant-context.error";
import { defineRlsContext, type RlsContext, type RlsContextModel } from "../../rls/rls-context";
import {
	TenantTransactionRunner,
	type RequestSystemOperations,
	type SessionStatementClient,
	type SystemOperationAuditEntry,
	type SystemOperationAuditLevel,
	type SystemOperationAuditLogger,
	type SystemOperationCatalogue,
	type TransactionDatabase,
} from "../tenant-transaction-runner";

const OperationSchema = z.enum(["outbox.publish", "tenant.enumerate", "audit.read"]);
type Operation = z.output<typeof OperationSchema>;
type Role = "app_runtime" | "app_enumerator";

const USER = "user-1";
const TENANT = "org-1";
const CORRELATION_ID = "corr-1";

const CATALOGUE: SystemOperationCatalogue<Operation, Role> = {
	defaultRole: "app_runtime",
	parse: (name: string): Operation => OperationSchema.parse(name),
	roleOf: (operation: Operation): Role => (operation === "tenant.enumerate" ? "app_enumerator" : "app_runtime"),
	auditLevelOf: (operation: Operation): SystemOperationAuditLevel => (operation === "outbox.publish" ? "routine" : "call"),
};

const RLS: RlsContextModel<Operation, Role> = defineRlsContext(CATALOGUE);

/** One transaction client: records the session statement's bind values and the scope it ran under. */
class RecordingTransaction implements SessionStatementClient {
	public readonly statements: (readonly string[])[] = [];
	public scope: RlsContext<Operation, Role> | undefined;

	public $executeRaw(_query: TemplateStringsArray, ...values: string[]): Promise<number> {
		this.statements.push(values);
		this.scope = RLS.storage.getStore();
		return Promise.resolve(1);
	}
}

class RecordingDatabase implements TransactionDatabase<RecordingTransaction> {
	public readonly transactions: RecordingTransaction[] = [];
	public connects = 0;

	public ensureConnected(): Promise<void> {
		this.connects += 1;
		return Promise.resolve();
	}

	public $transaction<TResult>(work: (tx: RecordingTransaction) => Promise<TResult>): Promise<TResult> {
		const tx = new RecordingTransaction();
		this.transactions.push(tx);
		return work(tx);
	}
}

class RecordingLogger implements SystemOperationAuditLogger<Operation, Role> {
	public readonly info: SystemOperationAuditEntry<Operation, Role>[] = [];
	public readonly debugged: SystemOperationAuditEntry<Operation, Role>[] = [];

	public log(entry: SystemOperationAuditEntry<Operation, Role>): void {
		this.info.push(entry);
	}

	public debug(entry: SystemOperationAuditEntry<Operation, Role>): void {
		this.debugged.push(entry);
	}
}

/** A request's audit entry (or none, outside a request). */
class RecordingRequest implements RequestSystemOperations<Operation> {
	public readonly recorded: Operation[] = [];

	public isRecorded(operation: Operation): boolean {
		return this.recorded.includes(operation);
	}

	public record(operation: Operation): void {
		this.recorded.push(operation);
	}
}

interface Harness {
	readonly runner: TenantTransactionRunner<RecordingTransaction, Operation, Role>;
	readonly database: RecordingDatabase;
	readonly logger: RecordingLogger;
	readonly request: RecordingRequest;
}

function harness(): Harness {
	const database = new RecordingDatabase();
	const logger = new RecordingLogger();
	const request = new RecordingRequest();
	const runner = new TenantTransactionRunner({ database, rls: RLS, catalogue: CATALOGUE, correlationId: (): string => CORRELATION_ID, requestOperations: request, logger });
	return { runner, database, logger, request };
}

/** The bind values of the only session statement of the only transaction. */
function onlySession(database: RecordingDatabase): readonly string[] {
	expect(database.transactions).toHaveLength(1);
	const [transaction] = database.transactions;
	const [statement] = transaction?.statements ?? [];
	return statement ?? [];
}

const answer = (): Promise<string> => Promise.resolve("done");

describe("TenantTransactionRunner.withTenantTransaction", () => {
	it("stamps the tenant user's session with the purpose and correlation id, in a scope that requires the tenant", async () => {
		const { runner, database } = harness();

		await expect(runner.withTenantTransaction({ userId: USER, tenantId: TENANT, purpose: "encryption" }, answer)).resolves.toBe("done");

		expect(onlySession(database)).toEqual(["app_runtime", USER, TENANT, "false", "", "", "", "encryption", CORRELATION_ID]);
		expect(database.transactions.map((tx: RecordingTransaction) => tx.scope)).toEqual([RLS.user(USER, TENANT, true)]);
		expect(database.connects).toBe(1);
	});
});

describe("TenantTransactionRunner.withRlsContext", () => {
	it("refuses a user scope that requires a tenant and has none, before touching the database", async () => {
		const { runner, database } = harness();

		await expect(runner.withRlsContext({ context: RLS.user(USER, null, true), reason: null }, answer)).rejects.toBeInstanceOf(MissingTenantContextError);
		expect(database.connects).toBe(0);
	});

	it("stamps a non-system scope with no purpose and writes no audit line", async () => {
		const { runner, database, logger } = harness();

		await runner.withRlsContext({ context: RLS.apiKey("key-1", TENANT, "store-1"), reason: null }, answer);

		expect(onlySession(database)).toEqual(["app_runtime", "", TENANT, "false", "", "key-1", "store-1", "", CORRELATION_ID]);
		expect(logger.info).toEqual([]);
	});

	it("refuses a system scope without an audit reason", async () => {
		const { runner } = harness();

		await expect(runner.withRlsContext({ context: RLS.system("audit.read"), reason: null }, answer)).rejects.toThrow("A system RLS transaction requires an audit reason.");
		await expect(runner.withRlsContext({ context: RLS.system("audit.read"), reason: "" }, answer)).rejects.toThrow("A system RLS transaction requires an audit reason.");
	});

	it("audits a system scope once per request, at debug for a routine operation, and stamps its reason", async () => {
		const { runner, database, logger, request } = harness();

		await runner.withRlsContext({ context: RLS.system("audit.read", USER, TENANT), reason: "first" }, answer);
		await runner.withRlsContext({ context: RLS.system("audit.read", USER, TENANT), reason: "second" }, answer);
		await runner.withRlsContext({ context: RLS.system("outbox.publish"), reason: "poll" }, answer);

		expect(logger.info).toEqual([
			{ event: "rls.system_operation", operation: "audit.read", role: "app_runtime", reason: "first", actorUserId: USER, correlationId: CORRELATION_ID },
		]);
		expect(logger.debugged.map((entry: SystemOperationAuditEntry<Operation, Role>) => entry.operation)).toEqual(["outbox.publish"]);
		expect(request.recorded).toEqual(["audit.read", "outbox.publish"]);
		expect(database.transactions.map((tx: RecordingTransaction) => tx.statements)).toContainEqual([
			["app_runtime", USER, TENANT, "true", "audit.read", "", "", "second", CORRELATION_ID],
		]);
	});
});

describe("TenantTransactionRunner.withBoundSession", () => {
	it("runs under the session bound to the call, keeping a reason only for a system session", async () => {
		const { runner, database } = harness();

		await RLS.storage.run(RLS.system("audit.read"), () => runner.withBoundSession("bound work", answer));
		await RLS.storage.run(RLS.user(USER, TENANT, true), () => runner.withBoundSession("ignored", answer));

		const purposes = database.transactions.map((tx: RecordingTransaction): string | undefined => {
			const [statement] = tx.statements;
			const [, , , , , , , purpose] = statement ?? [];
			return purpose;
		});
		expect(purposes).toEqual(["bound work", ""]);
	});

	it("fails closed when no session is bound", () => {
		const { runner } = harness();

		expect(() => runner.withBoundSession("nothing bound", answer)).toThrow(MissingTenantContextError);
	});
});

describe("TenantTransactionRunner.withSystemOperation", () => {
	it("runs under the operation's role with the bypass, audits every call and records it on the request", async () => {
		const { runner, database, logger, request } = harness();

		await runner.withSystemOperation({ operation: "tenant.enumerate", reason: "nightly", actorUserId: null }, answer);
		await runner.withSystemOperation({ operation: "tenant.enumerate", reason: "nightly", actorUserId: USER }, answer);

		expect(database.transactions.map((tx: RecordingTransaction) => tx.statements)).toEqual([
			[["app_enumerator", "", "", "true", "tenant.enumerate", "", "", "nightly", CORRELATION_ID]],
			[["app_enumerator", USER, "", "true", "tenant.enumerate", "", "", "nightly", CORRELATION_ID]],
		]);
		expect(database.transactions.map((tx: RecordingTransaction) => tx.scope?.kind)).toEqual(["system", "system"]);
		expect(logger.info).toHaveLength(2);
		expect(request.recorded).toEqual(["tenant.enumerate", "tenant.enumerate"]);
	});

	it("re-validates an operation name that reaches it untyped", async () => {
		const { runner } = harness();
		const configured: Operation = z.custom<Operation>(() => true).parse("not.allowlisted");

		await expect(runner.withSystemOperation({ operation: configured, reason: "x", actorUserId: null }, answer)).rejects.toThrow();
	});
});
