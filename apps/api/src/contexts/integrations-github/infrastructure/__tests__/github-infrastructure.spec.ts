import "reflect-metadata";

import { describe, expect, it, vi } from "vitest";

import { mountWithRecorder } from "../../../../../e2e/support/controller-harness";
import { storedFile } from "../../../../../e2e/support/file-lifecycle-fakes";
import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { systemActor } from "../../../../platform/application/actor-context";
import { TransactionalEventCollector } from "../../../../platform/application/events/transactional-event-collector";
import { ACCOUNT_ERASE_OPERATION } from "../../../../platform/application/personal-data/personal-data-erasure.registry";
import { PgListenConnection } from "../../../../platform/infrastructure/database/pg-listen-connection";
import { USER_OWNED_DATA_SCOPE } from "../../../../platform/infrastructure/unit-of-work/actor-to-rls-context";
import { PrismaReadExecutor } from "../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import type { StoredFileAccess } from "../../../files/public-api";
import { NotFoundException } from "@nestjs/common";

import { GithubRepositoryFileNotFoundError, GithubStoredTokenUnreadableError, GithubUnavailableError } from "../../application/errors/github.errors";
import type { LinkedGithubCredential } from "../../application/ports/github-credentials.port";
import { CommentPictureUploadsAdapter } from "../adapters/comment-picture-uploads.adapter";
import { GithubCredentialCipher } from "../adapters/github-credential.cipher";
import { GithubFileRegistrations } from "../adapters/github-file-registrations";
import { GithubRepositoryFilesAdapter } from "../adapters/github-repository-files.adapter";
import { GithubTokenOwnerAdapter } from "../adapters/github-token-owner.adapter";
import { GithubWebhookEndpointAdapter } from "../adapters/github-webhook-endpoint.adapter";
import { GithubWebhooksAdapter } from "../adapters/github-webhooks.adapter";
import { SYSTEM_GITHUB_CLOCK } from "../adapters/system-github-clock";
import { GithubHttpTransport, type GithubCredential, type GithubFetch } from "../github-api/github-http.transport";
import { GithubPullRequestClient } from "../github-api/github-pull-request.client";
import { GithubRepositoryFilesClient } from "../github-api/github-repository-files.client";
import { GithubWebhooksClient } from "../github-api/github-webhooks.client";
import { GITHUB_LINK_CARRY_OPERATION } from "../github-link-carry.operation";
import { githubListenConnection } from "../github-listen-connection";
import { githubEraser } from "../personal-data/github-erasure";
import { GithubScopeFactory } from "../persistence/github-scope.factory";
import { PrismaGithubAccountLinkReadRepository } from "../persistence/prisma-github-account-link.read-repository";
import { PrismaGithubAccountLinkRepository } from "../persistence/prisma-github-account-link.repository";
import { PrismaGithubWebhookStore } from "../persistence/prisma-github-webhook.store";

const USER_ID = "019a0000-0000-7000-8000-0000000000b1";
const LINKED: LinkedGithubCredential = { token: "github_pat_linked", login: "octocat" };
const TRANSPORT_CREDENTIAL: GithubCredential = { source: "linked", token: "github_pat_linked" };
const REPOSITORY = { owner: "Octo-Org", repository: "Hello-World" };
const FILE = { owner: "octo-org", repository: "hello-world", ref: "comment-assets", path: "a.png" };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const ENDPOINT = { url: "https://api.example.com/api/v1/github/webhook", secret: "s".repeat(40) };
const TOO_MANY_REQUESTS = 429;
const NOT_FOUND = 404;
const actor = systemActor("github.webhook.subscriptions", "job", null, "Test", null);

function json(body: object, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

/** A transport over GitHub answering each request in turn (the last answer repeats). */
function transportAnswering(...answers: readonly (() => Response)[]): GithubHttpTransport {
	let next = 0;
	const fetchGithub: GithubFetch = (): Promise<Response> => {
		const answer = answers[Math.min(next, answers.length - 1)] ?? ((): Response => json({}));
		next += 1;
		return Promise.resolve(answer());
	};
	return new GithubHttpTransport(createTestTypedConfig({}), fetchGithub);
}

describe("CommentPictureUploadsAdapter", () => {
	function uploads(found: boolean): { readonly adapter: CommentPictureUploadsAdapter; readonly deleted: string[] } {
		const deleted: string[] = [];
		const file = storedFile({ category: "GITHUB_COMMENT_IMAGE", mimeType: "image/png", uploadedById: USER_ID });
		const files: Pick<StoredFileAccess, "findFile" | "readStoredBytes" | "deleteStoredFile"> = {
			findFile: vi.fn<StoredFileAccess["findFile"]>(() => Promise.resolve(found ? file : null)),
			readStoredBytes: vi.fn<StoredFileAccess["readStoredBytes"]>(() => Promise.resolve(PNG)),
			deleteStoredFile: vi.fn<StoredFileAccess["deleteStoredFile"]>((stored, actorUserId) => {
				deleted.push(`${stored.id}:${actorUserId}`);
				return Promise.resolve();
			}),
		};
		return { adapter: new CommentPictureUploadsAdapter(files), deleted };
	}

	it("finds an upload with its extension, reads it and discards it", async () => {
		const { adapter, deleted } = uploads(true);
		const found = await adapter.find("file-1");

		expect(found).toMatchObject({ category: "GITHUB_COMMENT_IMAGE", uploadedById: USER_ID, extension: "png" });
		await expect(adapter.readBytes("file-1", 1_000)).resolves.toBe(PNG);
		await adapter.discard("file-1", USER_ID);
		expect(deleted).toHaveLength(1);
	});

	it("finds nothing, and refuses to read or discard, an upload that is gone", async () => {
		const { adapter } = uploads(false);

		await expect(adapter.find("file-1")).resolves.toBeNull();
		await expect(adapter.readBytes("file-1", 1_000)).rejects.toBeInstanceOf(NotFoundException);
		await expect(adapter.discard("file-1", USER_ID)).rejects.toBeInstanceOf(NotFoundException);
	});
});

describe("the GitHub adapters over their clients", () => {
	it("hands repository files, signed uploads and body links to the clients with the caller's token", async () => {
		const files = {
			commitFile: vi.fn<GithubRepositoryFilesClient["commitFile"]>(() => Promise.resolve(FILE)),
			readImage: vi.fn<GithubRepositoryFilesClient["readImage"]>(() => Promise.resolve({ bytes: PNG, mimeType: "image/png" })),
			readSignedUpload: vi.fn<GithubRepositoryFilesClient["readSignedUpload"]>(() => Promise.resolve({ bytes: PNG, mimeType: "image/png" })),
			fileExists: vi.fn<GithubRepositoryFilesClient["fileExists"]>(() => Promise.resolve(true)),
		};
		const pullRequests = { fetchBodyHtml: vi.fn<GithubPullRequestClient["fetchBodyHtml"]>(() => Promise.resolve("<p>no pictures</p>")) };
		const adapter = new GithubRepositoryFilesAdapter(files, pullRequests);

		await adapter.commitFile(LINKED, REPOSITORY, "a.png", PNG, "Add a picture");
		await expect(adapter.readImage(LINKED, FILE, 1_000)).resolves.toMatchObject({ mimeType: "image/png" });
		await expect(adapter.readSignedUpload("https://private-user-images.githubusercontent.com/x", "IC_node", 1_000)).resolves.toMatchObject({ bytes: PNG });
		await expect(adapter.fileExists(LINKED, FILE)).resolves.toBe(true);
		await expect(adapter.findSignedUploadLink(LINKED, "IC_node", "attachment-1")).resolves.toBeNull();

		expect(files.commitFile).toHaveBeenCalledWith(TRANSPORT_CREDENTIAL, REPOSITORY, "a.png", PNG, "Add a picture");
		expect(pullRequests.fetchBodyHtml).toHaveBeenCalledWith(TRANSPORT_CREDENTIAL, "IC_node");
	});

	it("asks GitHub who a token belongs to, and manages webhooks with the caller's token", async () => {
		const owner = new GithubTokenOwnerAdapter({
			fetchTokenOwner: vi.fn<GithubPullRequestClient["fetchTokenOwner"]>(() =>
				Promise.resolve({ user: { id: 583231, login: "octocat", avatar_url: "https://avatars.githubusercontent.com/u/583231" }, tokenExpiresAt: null }),
			),
		});
		const client = {
			canSee: vi.fn<GithubWebhooksClient["canSee"]>(() => Promise.resolve(true)),
			createHook: vi.fn<GithubWebhooksClient["createHook"]>(() => Promise.resolve(7n)),
			deleteHook: vi.fn<GithubWebhooksClient["deleteHook"]>(() => Promise.resolve()),
		};
		const hooks = new GithubWebhooksAdapter(client);

		await expect(owner.fetchTokenOwner("github_pat_new")).resolves.toStrictEqual({ githubUserId: 583231, login: "octocat", tokenExpiresAt: null });
		await expect(hooks.canSee(LINKED, REPOSITORY)).resolves.toBe(true);
		await expect(hooks.createHook(LINKED, REPOSITORY, ENDPOINT)).resolves.toBe(7n);
		await hooks.deleteHook(LINKED, REPOSITORY, 7n);
		expect(client.deleteHook).toHaveBeenCalledWith(TRANSPORT_CREDENTIAL, REPOSITORY, 7n);
	});

	it("reads the server's webhook settings, the wall clock and the carry operation's name", () => {
		const config = createTestTypedConfig({ GITHUB_WEBHOOK_URL: ENDPOINT.url, GITHUB_WEBHOOK_SECRET: ENDPOINT.secret });
		const before = Date.now();

		expect(new GithubWebhookEndpointAdapter(config).endpoint()).toStrictEqual(config.github.webhook);
		expect(SYSTEM_GITHUB_CLOCK.nowEpochMs()).toBeGreaterThanOrEqual(before);
		expect(GITHUB_LINK_CARRY_OPERATION).toBe("seed.github_link.carry");
	});

	it("registers who may upload a comment picture", async () => {
		const mounted = await mountWithRecorder(GithubFileRegistrations, "provider");

		mounted.instance.onModuleInit();

		expect(mounted.recorder.callsTo("register")).toHaveLength(1);
		await mounted.close();
	});

	it("opens the change listener's own named database session", () => {
		expect(githubListenConnection(createTestTypedConfig())()).toBeInstanceOf(PgListenConnection);
	});
});

describe("GithubCredentialCipher's key guard", () => {
	it("refuses a key that is not 32 bytes, however the config was built", () => {
		const config = createTestTypedConfig();
		const cipher = new GithubCredentialCipher({ github: { ...config.github, credentialEncryptionKeys: { 1: Buffer.from("short").toString("base64") } } });

		expect(() => cipher.encrypt("github_pat", USER_ID)).toThrow(GithubStoredTokenUnreadableError);
		expect(() => cipher.decrypt({ ciphertext: "a:b:c", keyVersion: 1 }, USER_ID)).toThrow(GithubStoredTokenUnreadableError);
	});
});

describe("the GitHub persistence", () => {
	const linkRow = {
		id: "link-1",
		userId: USER_ID,
		githubUserId: 583231n,
		githubLogin: "octocat",
		tokenCiphertext: "iv:tag:ct",
		tokenKeyVersion: 1,
		tokenExpiresAt: null,
		status: "ACTIVE",
		linkedAt: 1_791_000_000_000n,
	};

	it("builds the scope on one transaction, and erases a user's link", async () => {
		const prisma = new RecordingPrisma().answer("githubAccountLink.deleteMany", { count: 1 });
		const events = new TransactionalEventCollector();

		const scope = new GithubScopeFactory().create(prisma.client, events);

		expect(scope.accountLinks).toBeInstanceOf(PrismaGithubAccountLinkRepository);
		expect(scope.events).toBe(events);
		await expect(
			githubEraser(prisma.transactions()).erase({ userId: USER_ID, email: "ann@acme.test", actor: systemActor(ACCOUNT_ERASE_OPERATION, "job", null, "erasure", null) }),
		).resolves.toBe(1);
	});

	it("reads, links (with or without an expiry), unlinks and marks a link rejected", async () => {
		const prisma = new RecordingPrisma()
			.answer("githubAccountLink.findFirst", null, linkRow)
			.answer("githubAccountLink.upsert", linkRow)
			.answer("githubAccountLink.updateMany", { count: 1 }, { count: 0 });
		const links = new PrismaGithubAccountLinkRepository(prisma.client);
		const input = { userId: USER_ID, githubUserId: 583231, githubLogin: "octocat", token: { ciphertext: "iv:tag:ct", keyVersion: 1 } };

		await expect(links.findLive(USER_ID)).resolves.toBeNull();
		await expect(links.findLive(USER_ID)).resolves.toMatchObject({ githubLogin: "octocat", tokenExpiresAt: null });
		await links.upsert({ ...input, tokenExpiresAt: null });
		await links.upsert({ ...input, tokenExpiresAt: 1_794_614_400_000 });
		await expect(links.unlink(USER_ID, USER_ID)).resolves.toBe(true);
		await expect(links.unlink(USER_ID, USER_ID)).resolves.toBe(false);
		await links.markRejected(USER_ID);

		expect(prisma.callsTo("githubAccountLink.upsert")).toMatchObject([[{ update: { tokenExpiresAt: null } }], [{ update: { tokenExpiresAt: 1_794_614_400_000n } }]]);
	});

	it("reads the caller's own link under their session", async () => {
		const prisma = new RecordingPrisma().answer("githubAccountLink.findFirst", linkRow);
		const reads = new PrismaGithubAccountLinkReadRepository(new PrismaReadExecutor(prisma.transactions(), USER_OWNED_DATA_SCOPE));

		await expect(reads.findLive(actor, USER_ID)).resolves.toMatchObject({ userId: USER_ID });
	});

	it("keeps live-update subscriptions per lower-cased repository, claimed once and released by their own hook", async () => {
		const prisma = new RecordingPrisma()
			.answer("githubWebhookSubscription.findFirst", null, { githubHookId: 7n, createdAt: 1_791_000_000_000n })
			.answer("$queryRaw", [{ id: "subscription-1" }], []);
		const store = new PrismaGithubWebhookStore(prisma.transactions());

		await expect(store.findLive(REPOSITORY, USER_ID)).resolves.toBeNull();
		await expect(store.findLive(REPOSITORY, USER_ID)).resolves.toStrictEqual({ githubHookId: 7n, createdAt: 1_791_000_000_000 });
		await expect(store.claim(REPOSITORY, 7n, USER_ID)).resolves.toBe(true);
		await expect(store.claim(REPOSITORY, 8n, USER_ID)).resolves.toBe(false);
		await store.release(REPOSITORY, 7n, USER_ID, 1_791_000_000_000);

		expect(prisma.callsTo("githubWebhookSubscription.updateMany")).toMatchObject([[{ where: { owner: "octo-org", repository: "hello-world", githubHookId: 7n } }]]);
	});

	it("records a delivery once, announcing it only then, and prunes old ones", async () => {
		const prisma = new RecordingPrisma().answer("$queryRaw", [{ deliveryId: "delivery-1" }], []).answer("githubWebhookDelivery.deleteMany", { count: 3 });
		const store = new PrismaGithubWebhookStore(prisma.transactions());
		const delivery = { ...REPOSITORY, deliveryId: "delivery-1", event: "pull_request", pullRequestNumber: 42, receivedAt: 1_791_000_000_000, announcement: "{}" };

		await expect(store.record(delivery)).resolves.toBe(true);
		await expect(store.record(delivery)).resolves.toBe(false);
		await expect(store.prune(1_791_000_000_000)).resolves.toBe(3);
		expect(prisma.sqlOf("$executeRaw").filter((sql: string): boolean => sql.includes("pg_notify"))).toHaveLength(1);
	});
});

describe("the GitHub clients' failure paths", () => {
	it("passes on a failure creating, repointing or deleting a hook that is not GitHub hiding the repository", async () => {
		const rateLimited = (): Response => json({}, TOO_MANY_REQUESTS);

		await expect(new GithubWebhooksClient(transportAnswering(rateLimited)).createHook(TRANSPORT_CREDENTIAL, REPOSITORY, ENDPOINT)).rejects.toBeInstanceOf(
			GithubUnavailableError,
		);
		await expect(new GithubWebhooksClient(transportAnswering(rateLimited)).repointHook(TRANSPORT_CREDENTIAL, REPOSITORY, 7n, ENDPOINT)).rejects.toBeInstanceOf(
			GithubUnavailableError,
		);
		await expect(new GithubWebhooksClient(transportAnswering(rateLimited)).deleteHook(TRANSPORT_CREDENTIAL, REPOSITORY, 7n)).rejects.toBeInstanceOf(GithubUnavailableError);
	});

	it("creates a fresh hook when the hooks cannot be listed because GitHub hides the repository", async () => {
		const client = new GithubWebhooksClient(
			transportAnswering(
				(): Response => json({}, NOT_FOUND),
				(): Response => json({ id: 9, config: { url: ENDPOINT.url } }, 201),
			),
		);

		await expect(client.createHook(TRANSPORT_CREDENTIAL, REPOSITORY, ENDPOINT)).resolves.toBe(9n);
	});

	it("answers 404 for the pictures branch of a repository GitHub does not show, and passes on a failed branch start that is not a race", async () => {
		const noData = new GithubRepositoryFilesClient(transportAnswering((): Response => json({ data: null })));
		const noRepository = new GithubRepositoryFilesClient(transportAnswering((): Response => json({ data: { repository: null } })));
		const startFails = new GithubRepositoryFilesClient(
			transportAnswering(
				(): Response => json({ data: { repository: { ref: null } } }),
				(): Response => json({}, TOO_MANY_REQUESTS),
			),
		);

		await expect(noData.commitFile(TRANSPORT_CREDENTIAL, REPOSITORY, "a.png", PNG, "Add")).rejects.toBeInstanceOf(GithubRepositoryFileNotFoundError);
		await expect(noRepository.commitFile(TRANSPORT_CREDENTIAL, REPOSITORY, "a.png", PNG, "Add")).rejects.toBeInstanceOf(GithubRepositoryFileNotFoundError);
		await expect(startFails.commitFile(TRANSPORT_CREDENTIAL, REPOSITORY, "a.png", PNG, "Add")).rejects.toBeInstanceOf(GithubUnavailableError);
	});

	it("answers a picture larger than allowed (by its declared length) as not found", async () => {
		const client = new GithubRepositoryFilesClient(transportAnswering((): Response => new Response(PNG, { status: 200, headers: { "content-length": "5000" } })));

		await expect(client.readImage(TRANSPORT_CREDENTIAL, FILE, 1_000)).rejects.toBeInstanceOf(GithubRepositoryFileNotFoundError);
	});
});
