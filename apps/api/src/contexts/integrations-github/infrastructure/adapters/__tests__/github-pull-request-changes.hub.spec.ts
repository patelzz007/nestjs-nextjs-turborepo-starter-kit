import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import type { ListenConnection } from "../../../../../platform/infrastructure/database/pg-listen-connection";
import { GithubPullRequestCache } from "../../github-api/github-pull-request.cache";
import type { GithubChangeSignal } from "../../../application/ports/github-live-updates.port";
import { GithubPullRequestChangesHub } from "../github-pull-request-changes.hub";
import { GITHUB_PULL_REQUEST_CHANNEL } from "../../persistence/prisma-github-webhook.store";

const WEBHOOK = { GITHUB_WEBHOOK_URL: "https://api.example.com/api/v1/github/webhook", GITHUB_WEBHOOK_SECRET: "s".repeat(40) };

/** A listen connection the test drives; `failure` makes its connect reject, `closeFailure` its close. */
class FakeConnection implements ListenConnection {
	public readonly listened: string[] = [];
	public closed = false;
	public failure: Error | null = null;
	public closeFailure: Error | null = null;
	private notificationListener: (channel: string, payload: string | null) => void = (): void => undefined;
	private closeListener: (error: Error | null) => void = (): void => undefined;

	public connect(): Promise<void> {
		return this.failure === null ? Promise.resolve() : Promise.reject(this.failure);
	}

	public listen(channel: string): Promise<void> {
		this.listened.push(channel);
		return Promise.resolve();
	}

	public onNotification(listener: (channel: string, payload: string | null) => void): void {
		this.notificationListener = listener;
	}

	public onClose(listener: (error: Error | null) => void): void {
		this.closeListener = listener;
	}

	public close(): Promise<void> {
		this.closed = true;
		return this.closeFailure === null ? Promise.resolve() : Promise.reject(this.closeFailure);
	}

	public notify(payload: string | null): void {
		this.notificationListener(GITHUB_PULL_REQUEST_CHANNEL, payload);
	}

	public drop(error: Error | null = new Error("connection reset")): void {
		this.closeListener(error);
	}
}

interface Harness {
	readonly hub: GithubPullRequestChangesHub;
	readonly connections: FakeConnection[];
	readonly signals: GithubChangeSignal[];
	readonly invalidatePullRequest: MockInstance<GithubPullRequestCache["invalidatePullRequest"]>;
	readonly invalidateRepository: MockInstance<GithubPullRequestCache["invalidateRepository"]>;
}

function setup(env: Readonly<Record<string, string>> = WEBHOOK, prepare: (connection: FakeConnection, index: number) => void = (): void => undefined): Harness {
	const connections: FakeConnection[] = [];
	const cache = new GithubPullRequestCache({ nowEpochMs: (): number => 0 });
	const invalidatePullRequest = vi.spyOn(cache, "invalidatePullRequest");
	const invalidateRepository = vi.spyOn(cache, "invalidateRepository");
	const hub = new GithubPullRequestChangesHub(createTestTypedConfig(env), cache, (): FakeConnection => {
		const connection = new FakeConnection();
		prepare(connection, connections.length);
		connections.push(connection);
		return connection;
	});
	const signals: GithubChangeSignal[] = [];
	hub.observe().subscribe((signal: GithubChangeSignal): void => {
		signals.push(signal);
	});
	return { hub, connections, signals, invalidatePullRequest, invalidateRepository };
}

afterEach(() => {
	vi.useRealTimers();
});

describe("GithubPullRequestChangesHub", () => {
	it("listens only when this server receives webhooks", async () => {
		const off = setup({});
		off.hub.onModuleInit();
		expect(off.connections).toHaveLength(0);

		const on = setup();
		on.hub.onModuleInit();
		await vi.waitFor(() => {
			expect(on.connections.at(0)?.listened).toEqual([GITHUB_PULL_REQUEST_CHANNEL]);
		});
		await on.hub.onModuleDestroy();
		expect(on.connections.at(0)?.closed).toBe(true);
	});

	it("drops the cached reads of the pull request that changed, then tells the streams", async () => {
		const { hub, connections, signals, invalidatePullRequest, invalidateRepository } = setup();
		hub.onModuleInit();
		await vi.waitFor(() => {
			expect(connections).toHaveLength(1);
		});

		connections.at(0)?.notify(JSON.stringify({ owner: "octo-org", repository: "hello-world", number: 42 }));
		connections.at(0)?.notify(JSON.stringify({ owner: "octo-org", repository: "hello-world", number: null }));

		expect(invalidatePullRequest).toHaveBeenCalledWith("octo-org", "hello-world", 42);
		expect(invalidateRepository).toHaveBeenCalledWith("octo-org", "hello-world");
		expect(signals).toEqual([
			{ kind: "change", change: { owner: "octo-org", repository: "hello-world", number: 42 } },
			{ kind: "change", change: { owner: "octo-org", repository: "hello-world", number: null } },
		]);
		await hub.onModuleDestroy();
	});

	it("ignores an announcement it cannot read", async () => {
		const { hub, connections, signals } = setup();
		hub.onModuleInit();
		await vi.waitFor(() => {
			expect(connections).toHaveLength(1);
		});

		connections.at(0)?.notify("not json");
		connections.at(0)?.notify(JSON.stringify({ owner: "octo-org" }));
		connections.at(0)?.notify(null);

		expect(signals).toEqual([]);
		await hub.onModuleDestroy();
	});

	it("reconnects after losing its connection, and tells the streams to reload what they may have missed", async () => {
		vi.useFakeTimers();
		const { hub, connections, signals } = setup();
		hub.onModuleInit();
		await vi.waitFor(() => {
			expect(connections).toHaveLength(1);
		});

		connections.at(0)?.drop();
		await vi.advanceTimersByTimeAsync(1_000);

		expect(connections).toHaveLength(2);
		expect(signals).toEqual([{ kind: "resync" }]);
		await hub.onModuleDestroy();
	});

	it("retries a connection that could not open, backing off, with the driver's reason (or none) in the log", async () => {
		vi.useFakeTimers();
		const warnings: string[] = [];
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation((message: string): void => {
			warnings.push(message);
		});
		const { hub, connections, signals } = setup(WEBHOOK, (connection: FakeConnection, index: number): void => {
			connection.failure = index === 0 ? new Error("ECONNREFUSED") : null;
		});
		hub.onModuleInit();
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(1_000);

		expect(connections.map((connection: FakeConnection): boolean => connection.closed)).toStrictEqual([true, false]);
		expect(signals).toStrictEqual([{ kind: "resync" }]);

		const [, reconnected] = connections;
		reconnected?.drop(null);
		await hub.onModuleDestroy();
		await vi.advanceTimersByTimeAsync(60_000);

		expect(connections).toHaveLength(2);
		expect(warnings).toStrictEqual([
			"The pull-request change listener lost its connection (ECONNREFUSED); reconnecting in 1000 ms",
			"The pull-request change listener lost its connection (ended); reconnecting in 1000 ms",
		]);
		warn.mockRestore();
	});

	it("ignores a close reported after shutdown, and logs a close that fails", async () => {
		const debugged: string[] = [];
		const debug = vi.spyOn(Logger.prototype, "debug").mockImplementation((message: string): void => {
			debugged.push(message);
		});
		const { hub, connections } = setup(WEBHOOK, (connection: FakeConnection): void => {
			connection.closeFailure = new Error("socket already closed");
		});
		hub.onModuleInit();
		await vi.waitFor(() => {
			expect(connections).toHaveLength(1);
		});

		await hub.onModuleDestroy();
		const [closed] = connections;
		closed?.drop();

		expect(connections).toHaveLength(1);
		expect(debugged).toStrictEqual(["Closing the pull-request change listener failed: socket already closed"]);
		debug.mockRestore();
	});
});
