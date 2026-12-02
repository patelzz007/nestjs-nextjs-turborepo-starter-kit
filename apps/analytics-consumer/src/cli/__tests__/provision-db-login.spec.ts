// The `db:provision-login` script's wiring: it reads its two URLs, connects as the admin, provisions the login and
// always disconnects. Provisioning itself runs against a real Postgres in db-login.e2e-spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConsumerLogin } from "../../infrastructure/db-login";

/** What the replaced modules saw, and how provisioning answers. */
interface ProvisioningState {
	readonly clients: { connectionString: string; connected: boolean; ended: boolean }[];
	readonly provisioned: ConsumerLogin[];
	outcome: "created" | "updated" | Error;
}

const state = vi.hoisted((): ProvisioningState => ({ clients: [], provisioned: [], outcome: "created" }));

vi.mock("pg", () => ({
	default: {
		Client: class {
			private readonly _record: { connectionString: string; connected: boolean; ended: boolean };

			public constructor(options: { readonly connectionString: string }) {
				this._record = { connectionString: options.connectionString, connected: false, ended: false };
				state.clients.push(this._record);
			}

			public connect(): Promise<void> {
				this._record.connected = true;
				return Promise.resolve();
			}

			public end(): Promise<void> {
				this._record.ended = true;
				return Promise.resolve();
			}
		},
	},
}));

vi.mock("../../infrastructure/db-login", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../infrastructure/db-login")>()),
	provisionConsumerLogin: (_admin: object, login: ConsumerLogin): Promise<"created" | "updated"> => {
		state.provisioned.push(login);
		return state.outcome instanceof Error ? Promise.reject(state.outcome) : Promise.resolve(state.outcome);
	},
}));

const ADMIN_URL = "postgresql://postgres:postgres@localhost:5432/monorepo";
const CONSUMER_URL = "postgresql://analytics_login:a-long-enough-password@localhost:5432/monorepo";

/** Runs the script once, as `pnpm db:provision-login` would, and lets it finish. */
async function runScript(): Promise<{ readonly logged: string[]; readonly stderr: string[] }> {
	const logged: string[] = [];
	const stderr: string[] = [];
	vi.spyOn(console, "log").mockImplementation((line: string): void => void logged.push(line));
	vi.spyOn(console, "error").mockImplementation((line: string): void => void logged.push(line));
	vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array): boolean => stderr.push(String(chunk)) > 0);
	vi.resetModules();
	await import("../provision-db-login");
	await new Promise((resolve) => {
		setImmediate(resolve);
	});
	return { logged, stderr };
}

beforeEach((): void => {
	state.clients.length = 0;
	state.provisioned.length = 0;
	state.outcome = "created";
	process.exitCode = undefined;
});

afterEach((): void => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	process.exitCode = undefined;
});

describe("db:provision-login", () => {
	it("provisions the consumer's login over the admin connection, logs it, and disconnects", async () => {
		vi.stubEnv("ANALYTICS_CONSUMER_DB_ADMIN_URL", ADMIN_URL);
		vi.stubEnv("ANALYTICS_CONSUMER_DATABASE_URL", CONSUMER_URL);

		const { logged } = await runScript();

		expect(state.clients).toEqual([{ connectionString: ADMIN_URL, connected: true, ended: true }]);
		expect(state.provisioned).toEqual([{ roleName: "analytics_login", password: "a-long-enough-password" }]);
		expect(logged.join()).toContain('"event":"analytics.db_login_provisioned"');
		expect(logged.join()).toContain('"outcome":"created"');
		expect(process.exitCode).toBeUndefined();
	});

	it("prints the missing variables and exits 1 without connecting", async () => {
		vi.stubEnv("ANALYTICS_CONSUMER_DB_ADMIN_URL", "");
		vi.stubEnv("ANALYTICS_CONSUMER_DATABASE_URL", "");

		const { stderr } = await runScript();

		expect(stderr.join()).toContain("ANALYTICS_CONSUMER_DB_ADMIN_URL");
		expect(state.clients).toEqual([]);
		expect(process.exitCode).toBe(1);
	});

	it("refuses a consumer login whose password is too short, before connecting", async () => {
		vi.stubEnv("ANALYTICS_CONSUMER_DB_ADMIN_URL", ADMIN_URL);
		vi.stubEnv("ANALYTICS_CONSUMER_DATABASE_URL", "postgresql://analytics_login:short@localhost:5432/monorepo");

		const { logged } = await runScript();

		expect(logged.join()).toContain('"event":"analytics.db_login_provisioning_failed"');
		expect(state.clients).toEqual([]);
		expect(process.exitCode).toBe(1);
	});

	it("still disconnects, logs the reason and exits 1 when provisioning fails", async () => {
		vi.stubEnv("ANALYTICS_CONSUMER_DB_ADMIN_URL", ADMIN_URL);
		vi.stubEnv("ANALYTICS_CONSUMER_DATABASE_URL", CONSUMER_URL);
		state.outcome = new Error("role analytics_consumer does not exist");

		const { logged } = await runScript();

		expect(state.clients.at(0)?.ended).toBe(true);
		expect(logged.join()).toContain("role analytics_consumer does not exist");
		expect(process.exitCode).toBe(1);
	});
});
