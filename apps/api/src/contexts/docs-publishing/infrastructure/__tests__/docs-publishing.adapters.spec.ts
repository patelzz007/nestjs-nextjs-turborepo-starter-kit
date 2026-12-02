import type { DocsSyncRun } from "@prisma/client";
import { DocsSyncRunListQuerySchema, epochMs, type DocsSyncRunReport, type EpochMs } from "@workspace/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import { FixedClock } from "../../../../platform/application/__tests__/fixed-clock";
import { RedisNamespace } from "../../../../platform/infrastructure/redis/redis-namespace";
import { createDocsSyncDispatcher, createWebhookHandshakeStore } from "../docs-publishing.providers";
import { DocsSyncDispatchError, GithubWorkflowDispatcher } from "../github-workflow.dispatcher";
import { buildDocsSyncRunListWhere, PrismaDocsSyncRunRepository, toDocsSyncRunDetail, toDocsSyncRunSummary } from "../prisma-docs-sync-run.repository";
import { HANDSHAKE_TTL_MS, InMemoryWebhookHandshakeStore, RedisWebhookHandshakeStore, type HandshakeRedis } from "../webhook-handshake.stores";

const NOW = epochMs(1_800_000_000_000);

describe("GithubWorkflowDispatcher", () => {
	const target = { token: "gh-token", repository: "acme/kit", ref: "main" };

	it("starts the one fixed workflow on the one fixed branch", async () => {
		const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>().mockResolvedValue(new Response(null, { status: 204 }));

		await new GithubWorkflowDispatcher(target, send).dispatch({ trigger: "WEBHOOK", full: false });

		const [url, init] = send.mock.calls.at(0) ?? [];
		expect(url).toBe("https://api.github.com/repos/acme/kit/actions/workflows/docs-sync.yml/dispatches");
		expect(init?.body).toBe('{"ref":"main","inputs":{"trigger":"WEBHOOK","full":"false"}}');
		expect(init?.headers).toMatchObject({ Authorization: "Bearer gh-token" });
	});

	it("raises a refusal without the credential in it", async () => {
		const failure = new GithubWorkflowDispatcher(target, () => Promise.resolve(new Response("no", { status: 403 }))).dispatch({ trigger: "MANUAL", full: true });

		await expect(failure).rejects.toBeInstanceOf(DocsSyncDispatchError);
		await expect(failure).rejects.not.toThrow("gh-token");
	});
});

describe("InMemoryWebhookHandshakeStore", () => {
	it("keeps a token for the hour, and refuses one it cannot read back", async () => {
		const store = new InMemoryWebhookHandshakeStore("root", new FixedClock(NOW));
		const empty = new InMemoryWebhookHandshakeStore("root", new FixedClock(NOW));
		await store.put("NOTION", "secret_abc");
		await empty.put("NOTION", "");

		await expect(store.find("NOTION")).resolves.toMatchObject({ verificationToken: "secret_abc", receivedAt: NOW });
		await expect(empty.find("NOTION")).rejects.toBeInstanceOf(ZodError);
	});

	it("forgets a token after the hour", async () => {
		let now: EpochMs = NOW;
		const store = new InMemoryWebhookHandshakeStore("root", { now: (): EpochMs => now });
		await store.put("NOTION", "secret_abc");

		now = epochMs(NOW + HANDSHAKE_TTL_MS);

		await expect(store.find("NOTION")).resolves.toBeNull();
	});
});

describe("RedisWebhookHandshakeStore", () => {
	function fakeRedis(): { readonly redis: HandshakeRedis; readonly values: Map<string, string>; readonly set: ReturnType<typeof vi.fn> } {
		const values = new Map<string, string>();
		const set = vi.fn<HandshakeRedis["set"]>((key: string, value: string) => {
			values.set(key, value);
			return Promise.resolve("OK");
		});
		return { values, set, redis: { get: (key: string) => Promise.resolve(values.get(key) ?? null), set } };
	}

	function store(fake: ReturnType<typeof fakeRedis>, rootSecret = "root"): RedisWebhookHandshakeStore {
		return new RedisWebhookHandshakeStore(fake.redis, new RedisNamespace("test"), rootSecret, new FixedClock(NOW));
	}

	it("keeps the token encrypted, with an expiry", async () => {
		const fake = fakeRedis();

		await store(fake).put("NOTION", "secret_abc");

		expect(fake.set).toHaveBeenCalledWith("test:docs-publishing:handshake:NOTION", expect.any(String), "PX", HANDSHAKE_TTL_MS);
		expect([...fake.values.values()].join("")).not.toContain("secret_abc");
		await expect(store(fake).find("NOTION")).resolves.toMatchObject({ verificationToken: "secret_abc", receivedAt: NOW });
	});

	it("answers null when nothing is waiting", async () => {
		await expect(store(fakeRedis()).find("NOTION")).resolves.toBeNull();
	});

	it("treats a value it cannot open as absent: Notion can send it again", async () => {
		const fake = fakeRedis();
		await store(fake).put("NOTION", "secret_abc");

		await expect(store(fake, "rotated-secret").find("NOTION")).resolves.toBeNull();
	});

	it("treats a malformed value as absent", async () => {
		const fake = fakeRedis();
		fake.values.set("test:docs-publishing:handshake:NOTION", '{"sealedToken":1}');

		await expect(store(fake).find("NOTION")).resolves.toBeNull();
	});
});

describe("run rows", () => {
	const row: DocsSyncRun = {
		id: "0194f3a0-0000-7000-8000-000000000001",
		createdAt: 1n,
		createdBy: null,
		updatedAt: 1n,
		updatedBy: null,
		isDeleted: false,
		deletedAt: null,
		deletedBy: null,
		runId: "run-1",
		source: "NOTION",
		trigger: "WEBHOOK",
		status: "PARTIAL",
		converterVersion: 1,
		pagesProcessed: 1,
		pagesUnchanged: 2,
		pagesRemoved: 0,
		pagesHeldBack: 1,
		warnings: 0,
		heldBack: [{ sourceId: "p", title: "Page", slug: null, sourceUrl: null, issues: [{ blockId: null, blockType: null, reason: "Why.", fix: "How." }] }],
		errorSummary: null,
		pullRequestUrl: null,
		commitSha: null,
		startedAt: 10n,
		finishedAt: 20n,
	};

	it("maps a row to the list and detail contracts", () => {
		expect(toDocsSyncRunSummary(row)).toMatchObject({ runId: "run-1", startedAt: 10, finishedAt: 20 });
		expect(toDocsSyncRunSummary(row)).not.toHaveProperty("heldBack");
		expect(toDocsSyncRunDetail(row).heldBack).toHaveLength(1);
	});

	it("never trusts stored JSON", () => {
		expect(() => toDocsSyncRunDetail({ ...row, heldBack: [{ wrong: true }] })).toThrow();
	});

	it("builds the filter", () => {
		const query = DocsSyncRunListQuerySchema.parse({ filter: { status: { eq: "FAILED" } } });

		expect(buildDocsSyncRunListWhere(query)).toEqual({ AND: [{ status: { equals: "FAILED" } }] });
	});

	describe("PrismaDocsSyncRunRepository", () => {
		const prisma = new RecordingPrisma();
		const repository = new PrismaDocsSyncRunRepository(prisma.transactions());
		const actor: ActorContext = systemActor("docs_publishing.read", "job", null, "docs console", null);
		const report: DocsSyncRunReport = {
			runId: "run-2",
			source: "NOTION",
			trigger: "WEBHOOK",
			status: "SUCCEEDED",
			converterVersion: 1,
			pagesProcessed: 1,
			pagesUnchanged: 0,
			pagesRemoved: 0,
			pagesHeldBack: 0,
			warnings: 0,
			heldBack: [],
			errorSummary: null,
			pullRequestUrl: null,
			commitSha: null,
			startedAt: epochMs(10),
			finishedAt: epochMs(20),
		};

		beforeEach(() => {
			prisma.reset();
		});

		it("records a run once per run id, answering whether it is new and how the previous run went", async () => {
			prisma.answer("docsSyncRun.findUnique", null, { id: row.id }).answer("docsSyncRun.findFirst", { status: "FAILED" }, null);

			await expect(repository.record(report)).resolves.toEqual({ isNew: true, previousStatus: "FAILED" });
			await expect(repository.record(report)).resolves.toEqual({ isNew: false, previousStatus: null });
			expect(prisma.argsOf("docsSyncRun.upsert")).toMatchObject([{ where: { runId: "run-2" }, create: { runId: "run-2", startedAt: BigInt(10) } }, {}]);
		});

		it("prunes the runs past their retention", async () => {
			prisma.answer("docsSyncRun.deleteMany", { count: 4 });

			await expect(repository.prune(NOW)).resolves.toBe(4);
		});

		it("lists, finds and reads the latest runs", async () => {
			prisma
				.answer("docsSyncRun.findMany", [row])
				.answer("docsSyncRun.count", 1)
				.answer("docsSyncRun.findUnique", row, null)
				.answer("docsSyncRun.findFirst", row, null, null, row);

			await expect(repository.list(actor, DocsSyncRunListQuerySchema.parse({}))).resolves.toMatchObject({ items: [{ runId: "run-1" }] });
			await expect(repository.findById(actor, row.id)).resolves.toMatchObject({ runId: "run-1" });
			await expect(repository.findById(actor, row.id)).resolves.toBeNull();
			await expect(repository.latest(actor)).resolves.toMatchObject({ latestRun: { runId: "run-1" }, latestGoodRun: null });
			await expect(repository.latest(actor)).resolves.toMatchObject({ latestRun: null, latestGoodRun: { runId: "run-1" } });
		});

		it("filters by trigger and source, continuing after a cursor", async () => {
			const older = { ...row, id: "0194f3a0-0000-7000-8000-000000000002", runId: "run-0", startedAt: 5n };
			prisma.answer("docsSyncRun.findMany", [row, older], [older]).answer("docsSyncRun.count", 2);
			const filter = { trigger: { eq: "WEBHOOK" }, source: { eq: "NOTION" } };

			const first = await repository.list(actor, DocsSyncRunListQuerySchema.parse({ limit: 1, filter }));
			const next = await repository.list(actor, DocsSyncRunListQuerySchema.parse({ limit: 1, cursor: first.nextCursor, filter }));

			expect(next.items).toMatchObject([{ runId: "run-0" }]);
			expect(prisma.argsOf("docsSyncRun.findMany")).toMatchObject([{ where: { AND: [{ trigger: { equals: "WEBHOOK" } }, { source: { equals: "NOTION" } }] } }, {}]);
		});
	});
});

describe("docs-publishing providers", () => {
	const config = createTestTypedConfig();

	it("builds a dispatcher only with the GitHub credential, repository and branch together", () => {
		expect(createDocsSyncDispatcher(config)).toBeNull();
		expect(
			createDocsSyncDispatcher(
				createTestTypedConfig({ DOCS_SYNC_GITHUB_TOKEN: "ghp_docs", DOCS_SYNC_GITHUB_REPOSITORY: "acme/kit", DOCS_SYNC_GITHUB_REF: "main" }),
				(): Promise<Response> => Promise.resolve(new Response(null, { status: 204 })),
			),
		).toBeInstanceOf(GithubWorkflowDispatcher);
	});

	it("keeps the handshake in Redis where it runs, else in this process", () => {
		const redis: HandshakeRedis = { get: (): Promise<string | null> => Promise.resolve(null), set: (): Promise<string | null> => Promise.resolve("OK") };

		expect(createWebhookHandshakeStore(null, config, new FixedClock(NOW))).toBeInstanceOf(InMemoryWebhookHandshakeStore);
		expect(createWebhookHandshakeStore(redis, config, new FixedClock(NOW))).toBeInstanceOf(RedisWebhookHandshakeStore);
	});
});
