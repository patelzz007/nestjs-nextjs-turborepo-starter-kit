import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { defineRlsContext, type RlsContextModel } from "../rls-context";
import { applyRlsSession, checkoutError, deliverCheckout, RlsPool, stampCheckout, type CheckedOutConnection, type RlsSessionConnection } from "../rls-pool";

/** The restricted role the pool switches every checkout to. */
const RUNTIME_ROLE = "app_runtime";

/** A product's RLS context with one allowlisted operation. */
const RLS: RlsContextModel<"outbox.publish", typeof RUNTIME_ROLE> = defineRlsContext({
	defaultRole: RUNTIME_ROLE,
	parse: (name: string): "outbox.publish" => z.literal("outbox.publish").parse(name),
	roleOf: (): typeof RUNTIME_ROLE => RUNTIME_ROLE,
});

/** One statement the pool checkout sent: the SQL and its bind parameters. */
interface SentQuery {
	readonly sql: string;
	readonly values: readonly string[];
}

/** A connection that records what the checkout stamps on it. */
class RecordingClient implements RlsSessionConnection {
	public readonly sent: SentQuery[] = [];

	public query(sql: string, values: string[]): Promise<object> {
		this.sent.push({ sql, values });
		return Promise.resolve({ rowCount: 1 });
	}

	/** The value set for one `app.*` / `role` setting. */
	public setting(name: string): string | undefined {
		const [value] = this.sent.find((query: SentQuery): boolean => query.sql.includes(`'${name}'`))?.values ?? [];
		return value;
	}
}

/** A checked-out connection whose stamping fails with `failure` (or succeeds), recording how it was given back. */
class CheckedOutClient extends RecordingClient implements CheckedOutConnection {
	public readonly releases: (boolean | Error | undefined)[] = [];

	public constructor(private readonly _failure: Error | null = null) {
		super();
	}

	public override query(sql: string, values: string[]): Promise<object> {
		if (this._failure !== null) {
			return Promise.reject(this._failure);
		}
		return super.query(sql, values);
	}

	public release(err?: Error | boolean): void {
		this.releases.push(err);
	}
}

/**
 * A driver error that carries more than a message (like `pg`'s `DatabaseError`, with its `code` and `severity`):
 * only a bare message is kept, so this one gets the generic text instead.
 */
class CheckoutRefusal extends Error {
	public constructor(public readonly reason: string) {
		super(reason);
	}
}

describe("stampCheckout", () => {
	it("hands back a connection switched to the runtime role", async () => {
		const client = new CheckedOutClient();

		await expect(stampCheckout(client, RUNTIME_ROLE)).resolves.toBe(client);
		expect(client.setting("role")).toBe("app_runtime");
		expect(client.releases).toEqual([]);
	});

	it("destroys a connection it cannot switch, keeping only the error's message", async () => {
		const failing = new CheckedOutClient(new Error("permission denied to set role"));
		const strange = new CheckedOutClient(new CheckoutRefusal("no message"));

		await expect(stampCheckout(failing, RUNTIME_ROLE)).rejects.toThrow("permission denied to set role");
		await expect(stampCheckout(strange, RUNTIME_ROLE)).rejects.toThrow("Failed to apply Postgres RLS session on pool checkout.");
		expect(failing.releases).toEqual([true]);
		expect(strange.releases).toEqual([true]);
	});
});

describe("deliverCheckout", () => {
	it("gives the callback the connection and a way to give it back", async () => {
		const client = new CheckedOutClient();
		const delivered = new Promise<CheckedOutClient | undefined>((resolve) => {
			deliverCheckout(Promise.resolve(client), (err, checkedOut, done): void => {
				done?.(false);
				resolve(err === undefined ? checkedOut : undefined);
			});
		});

		await expect(delivered).resolves.toBe(client);
		expect(client.releases).toEqual([false]);
	});

	it("gives the callback the failure's message, or a generic one", async () => {
		const failed = (ready: Promise<CheckedOutClient>): Promise<Error | undefined> =>
			new Promise((resolve) => {
				deliverCheckout(ready, (err): void => {
					resolve(err);
				});
			});

		await expect(failed(Promise.reject(new Error("too many clients")))).resolves.toEqual(new Error("too many clients"));
		await expect(failed(Promise.reject(new CheckoutRefusal("no message")))).resolves.toEqual(new Error("Failed to check out a Postgres client."));
	});
});

describe("checkoutError", () => {
	it("keeps only the message of a thrown error", () => {
		expect(checkoutError(new Error("boom"), "fallback")).toEqual(new Error("boom"));
		expect(checkoutError(new CheckoutRefusal("x"), "fallback")).toEqual(new Error("fallback"));
	});
});

describe("RlsPool", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("checks out through the stamping path in both the promise and the callback form", async () => {
		vi.spyOn(Pool.prototype, "connect").mockRejectedValue(new Error("no database in a unit test"));
		const pool = new RlsPool({ connectionString: "postgres://unit@localhost:1/none", max: 1, idleTimeoutMillis: 1, allowExitOnIdle: true, runtimeRole: RUNTIME_ROLE });

		await expect(pool.connect()).rejects.toThrow("no database in a unit test");
		await expect(
			new Promise<Error | undefined>((resolve) => {
				pool.connect((err): void => {
					resolve(err);
				});
			}),
		).resolves.toEqual(new Error("no database in a unit test"));
		await pool.end();
	});
});

describe("applyRlsSession", () => {
	it("switches to the restricted role and does not copy a bound user onto the connection", async () => {
		const client = new RecordingClient();
		await RLS.storage.run(RLS.user("user-1", "org-a", false), () => applyRlsSession(client, RUNTIME_ROLE));

		expect(client.setting("role")).toBe("app_runtime");
		expect(client.setting("app.current_user_id")).toBeUndefined();
		expect(client.setting("app.current_tenant_id")).toBeUndefined();
		expect(client.setting("app.rls_bypass")).toBeUndefined();
		expect(client.setting("app.correlation_id")).toBeUndefined();
		expect(client.sent).toHaveLength(1);
	});

	it("does not copy a system operation onto the connection", async () => {
		const client = new RecordingClient();
		await RLS.storage.run(RLS.system("outbox.publish"), () => applyRlsSession(client, RUNTIME_ROLE));

		expect(client.setting("role")).toBe("app_runtime");
		expect(client.setting("app.system_operation")).toBeUndefined();
	});

	it("still checks out when the bound user has no tenant; the transaction service owns that refusal", async () => {
		const client = new RecordingClient();

		await expect(RLS.storage.run(RLS.user("user-1", null, true), () => applyRlsSession(client, RUNTIME_ROLE))).resolves.toBeUndefined();
		expect(client.setting("role")).toBe("app_runtime");
		expect(client.setting("app.current_tenant_id")).toBeUndefined();
	});
});
