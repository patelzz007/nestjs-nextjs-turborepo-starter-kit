import {
	epochMs,
	type CompleteFileUploadResponse,
	type CreateFileUploadUrlResponse,
	type EpochMs,
	type FileDownloadDisposition,
	type MerchantKybProfileResponse,
	type TenantInvitationStatus,
} from "@workspace/shared";
import { describe, expect, it } from "vitest";

import type { ActorContext } from "../../../../platform/application/actor-context";
import { NotFoundError } from "../../../../platform/application/errors/app-error";
import type { AccountProvisioningPort, OnboardingAccountPlan } from "../../../../platform/application/ports/account-provisioning.port";
import { FakeMerchantAccessPort } from "../../../../platform/application/__tests__/fakes/fake-merchant-access.port";
import { FileVerdictReached } from "../../../files/public-api";
import { KybAlreadyApprovedError, MerchantInviteExpiredError, OnboardingDocumentsClosedError } from "../../domain/errors/tenants.errors";
import { CompleteOnboardingDocumentUploadCommand } from "../commands/complete-onboarding-document-upload/complete-onboarding-document-upload.command";
import { CompleteOnboardingDocumentUploadHandler } from "../commands/complete-onboarding-document-upload/complete-onboarding-document-upload.handler";
import { CompleteOnboardingDocumentUploadsCommand } from "../commands/complete-onboarding-document-uploads/complete-onboarding-document-uploads.command";
import { CompleteOnboardingDocumentUploadsHandler } from "../commands/complete-onboarding-document-uploads/complete-onboarding-document-uploads.handler";
import { RequestOnboardingDocumentUploadCommand } from "../commands/request-onboarding-document-upload/request-onboarding-document-upload.command";
import { RequestOnboardingDocumentUploadHandler } from "../commands/request-onboarding-document-upload/request-onboarding-document-upload.handler";
import { RequestOnboardingDocumentUploadsCommand } from "../commands/request-onboarding-document-uploads/request-onboarding-document-uploads.command";
import { RequestOnboardingDocumentUploadsHandler } from "../commands/request-onboarding-document-uploads/request-onboarding-document-uploads.handler";
import { SubmitKybCommand, type SubmitKybInput } from "../commands/submit-kyb/submit-kyb.command";
import { SubmitKybHandler } from "../commands/submit-kyb/submit-kyb.handler";
import { SubmitOnboardingDocumentsCommand } from "../commands/submit-onboarding-documents/submit-onboarding-documents.command";
import { SubmitOnboardingDocumentsHandler } from "../commands/submit-onboarding-documents/submit-onboarding-documents.handler";
import { ReconcileKybOnFileVerdict } from "../event-handlers/in-transaction/reconcile-kyb-on-file-verdict.in-transaction-handler";
import type { KybDownload, KybFileAccessPort, KybFileDescriptor, KybUploadRequest } from "../ports/kyb-files.port";
import type { KybEvidenceReader, KybReadPort, OnboardingInviteView } from "../ports/kyb-read.port";
import { GetKybDocumentDownloadUrlQuery, type KybDocumentRequester } from "../queries/get-kyb-document-download-url/get-kyb-document-download-url.query";
import { GetKybDocumentDownloadUrlHandler } from "../queries/get-kyb-document-download-url/get-kyb-document-download-url.handler";
import { GetKybProfileQuery } from "../queries/get-kyb-profile/get-kyb-profile.query";
import { GetKybProfileHandler } from "../queries/get-kyb-profile/get-kyb-profile.handler";
import { GetOnboardingDocumentStatusQuery } from "../queries/get-onboarding-document-status/get-onboarding-document-status.query";
import { GetOnboardingDocumentStatusHandler } from "../queries/get-onboarding-document-status/get-onboarding-document-status.handler";
import { PreviewOnboardingInviteQuery } from "../queries/preview-onboarding-invite/preview-onboarding-invite.query";
import { PreviewOnboardingInviteHandler } from "../queries/preview-onboarding-invite/preview-onboarding-invite.handler";
import {
	ADMIN_ID,
	anonymousActor,
	CLOCK,
	FakeInviteTokens,
	FakeTenantDirectory,
	NOW,
	OWNER_ID,
	TENANT_ID,
	TENANT_SLUG,
	TenancyStore,
	TOKEN_HASH_PREFIX,
	userActor,
} from "./fakes/tenancy-store.fakes";

const RAW_TOKEN = "onboarding-token";
const FILE_A = "0199a1b2-0000-7000-8000-0000000000f1";
const FILE_B = "0199a1b2-0000-7000-8000-0000000000f2";
const CHECKSUM = "a".repeat(64);
const UPLOAD = { fileName: "ssm.pdf", mimeType: "application/pdf", sizeBytes: 2048, checksumSha256: CHECKSUM } satisfies KybUploadRequest;

const ACCEPTED_INVITE: OnboardingInviteView = {
	id: "invitation-accepted",
	email: "owner@kopi.example",
	status: "ACCEPTED",
	tenantId: TENANT_ID,
	tenantSlug: TENANT_SLUG,
	businessName: "Kopi & Co",
	city: "KUALA_LUMPUR",
	expiresAt: epochMs(NOW + 1),
	acceptedByUserId: OWNER_ID,
	acceptedAt: NOW,
	documentsSubmittedAt: null,
};

const PROFILE: MerchantKybProfileResponse = {
	tenantId: TENANT_ID,
	businessName: "Kopi & Co",
	legalName: "Kopi & Co Sdn Bhd",
	addressText: "KLCC",
	contactPhone: "+60123456789",
	contactEmail: "owner@kopi.example",
	city: "KUALA_LUMPUR",
	kybStatus: "PENDING",
	kybFields: null,
	documents: [],
	status: "ACTIVE",
};

/** The KYB read side: one onboarding invite (by the fake token hash), one profile, and the evidence the store links. */
class FakeKybRead implements KybReadPort {
	public readonly evidenceReads: { readonly actor: ActorContext; readonly reader: KybEvidenceReader }[] = [];

	public constructor(
		private readonly store: TenancyStore,
		private readonly invite: OnboardingInviteView | null,
		private readonly profile: MerchantKybProfileResponse | null = PROFILE,
	) {}

	public getProfile(): Promise<MerchantKybProfileResponse | null> {
		return Promise.resolve(this.profile);
	}

	public findActiveEvidence(actor: ActorContext, tenantId: string, fileId: string, reader: KybEvidenceReader): Promise<KybFileDescriptor | null> {
		this.evidenceReads.push({ actor, reader });
		const linked = (this.store.evidence.get(tenantId) ?? []).includes(fileId);
		return Promise.resolve(linked ? (this.store.files.get(fileId) ?? null) : null);
	}

	public findOnboardingInvite(tokenHash: string, statuses: readonly TenantInvitationStatus[]): Promise<OnboardingInviteView | null> {
		const matches = this.invite !== null && tokenHash === `${TOKEN_HASH_PREFIX}${RAW_TOKEN}` && statuses.includes(this.invite.status);
		return Promise.resolve(matches ? this.invite : null);
	}
}

/** Signed upload tickets, completions and downloads over the store's files. */
class FakeKybFiles implements KybFileAccessPort {
	public readonly tickets: { readonly uploaderUserId: string; readonly tenantId: string; readonly upload: KybUploadRequest }[] = [];
	public readonly completed: { readonly uploaderUserId: string; readonly fileId: string }[] = [];

	public constructor(private readonly store: TenancyStore) {}

	public describe(fileIds: readonly string[]): Promise<readonly KybFileDescriptor[]> {
		return this.store.scope.kybFiles.describe(fileIds);
	}

	public createDownloadUrl(fileId: string, disposition: FileDownloadDisposition): Promise<KybDownload> {
		return Promise.resolve({ downloadUrl: `https://files.test/${fileId}?disposition=${disposition}`, expiresAt: epochMs(NOW + 1) });
	}

	public createUploadUrl(uploaderUserId: string, tenantId: string, upload: KybUploadRequest): Promise<CreateFileUploadUrlResponse> {
		this.tickets.push({ uploaderUserId, tenantId, upload });
		return Promise.resolve({ fileId: FILE_A, objectPath: `kyb/${upload.fileName}`, expiresIn: 300, method: "PUT", uploadUrl: "https://files.test/upload" });
	}

	public completeUpload(uploaderUserId: string, fileId: string): Promise<CompleteFileUploadResponse> {
		this.completed.push({ uploaderUserId, fileId });
		return Promise.resolve({
			file: {
				id: fileId,
				category: "MERCHANT_KYB",
				visibility: "PRIVATE",
				originalName: "ssm.pdf",
				mimeType: "application/pdf",
				sizeBytes: 2048,
				status: "SCANNING",
				scanStatus: null,
				publicUrl: null,
				uploadedAt: NOW,
			},
		});
	}
}

class FakeAccounts implements AccountProvisioningPort {
	public hashPassword(): Promise<string> {
		return Promise.resolve("hashed");
	}

	public checkOnboardingCredentials(): Promise<OnboardingAccountPlan> {
		return Promise.reject(new Error("not used"));
	}

	public ensureDefaultRole(): Promise<void> {
		return Promise.resolve();
	}

	public accountExists(): Promise<boolean> {
		return Promise.resolve(true);
	}

	public sendVerificationEmailIfUnverified(): Promise<void> {
		return Promise.resolve();
	}
}

/** The onboarding merchant's own KYB uploads, and someone else's. */
function seedUploads(store: TenancyStore): void {
	store.seedFile({ id: FILE_A, uploadedById: OWNER_ID });
	store.seedFile({ id: FILE_B, uploadedById: ADMIN_ID });
}

const SUBMISSION: SubmitKybInput = {
	tenantSlug: TENANT_SLUG,
	businessName: "Kopi & Co",
	legalName: "  Kopi & Co Sdn Bhd  ",
	addressText: " KLCC ",
	contactPhone: " +60123456789 ",
	registrationNo: "202601234567",
	taxId: "C1234567890",
	documentType: "SSM",
	documentFileIds: [FILE_A],
};

describe("SubmitKybHandler", () => {
	it("submits trimmed details and evidence for review, audited with the status it moved from, and answers the profile", async () => {
		const store = new TenancyStore();
		store.seedVerification("ACTION_REQUIRED");
		seedUploads(store);

		const profile = await new SubmitKybHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), new FakeKybRead(store, null), CLOCK).execute(
			new SubmitKybCommand(userActor(OWNER_ID), SUBMISSION),
		);

		expect(profile).toStrictEqual(PROFILE);
		expect(store.verifications.get(TENANT_ID)?.pendingApplication).toMatchObject({
			legalName: "Kopi & Co Sdn Bhd",
			addressText: "KLCC",
			contactPhone: "+60123456789",
			category: null,
		});
		expect(store.evidence.get(TENANT_ID)).toStrictEqual([FILE_A]);
		expect(store.audit).toMatchObject([{ action: "merchant.kyb_submitted", metadata: { previousStatus: "ACTION_REQUIRED", status: "PENDING" } }]);
	});

	it("refuses a tenant with no merchant profile (before or after the write), and an approved review", async () => {
		await expect(
			new SubmitKybHandler(new TenancyStore().uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), new FakeKybRead(new TenancyStore(), null), CLOCK).execute(
				new SubmitKybCommand(userActor(OWNER_ID), SUBMISSION),
			),
		).rejects.toBeInstanceOf(NotFoundError);

		const vanished = new TenancyStore();
		vanished.seedVerification("PENDING");
		seedUploads(vanished);
		await expect(
			new SubmitKybHandler(vanished.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), new FakeKybRead(vanished, null, null), CLOCK).execute(
				new SubmitKybCommand(userActor(OWNER_ID), SUBMISSION),
			),
		).rejects.toBeInstanceOf(NotFoundError);

		const approved = new TenancyStore();
		approved.seedVerification("APPROVED");
		await expect(
			new SubmitKybHandler(approved.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), new FakeKybRead(approved, null), CLOCK).execute(
				new SubmitKybCommand(userActor(OWNER_ID), SUBMISSION),
			),
		).rejects.toBeInstanceOf(KybAlreadyApprovedError);
	});
});

describe("GetKybProfileHandler", () => {
	it("answers the profile to a member allowed to view verification, and not found without one", async () => {
		const store = new TenancyStore();
		const query = new GetKybProfileQuery(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG });

		expect(await new GetKybProfileHandler(new FakeTenantDirectory(), new FakeMerchantAccessPort(), new FakeKybRead(store, null)).execute(query)).toStrictEqual(PROFILE);
		await expect(new GetKybProfileHandler(new FakeTenantDirectory(), new FakeMerchantAccessPort(), new FakeKybRead(store, null, null)).execute(query)).rejects.toBeInstanceOf(
			NotFoundError,
		);
	});
});

describe("GetKybDocumentDownloadUrlHandler", () => {
	function download(
		store: TenancyStore,
		requester: KybDocumentRequester,
		documentId: string,
		read = new FakeKybRead(store, null),
	): ReturnType<GetKybDocumentDownloadUrlHandler["execute"]> {
		return new GetKybDocumentDownloadUrlHandler(new FakeTenantDirectory(), new FakeMerchantAccessPort(), read, new FakeKybFiles(store)).execute(
			new GetKybDocumentDownloadUrlQuery(userActor(requester.kind === "admin" ? ADMIN_ID : OWNER_ID), { requester, documentId, disposition: "attachment" }),
		);
	}

	it("signs a download of active evidence for the merchant (as itself in the tenant) and for an admin (cross-tenant)", async () => {
		const store = new TenancyStore();
		seedUploads(store);
		store.evidence.set(TENANT_ID, [FILE_A]);
		const read = new FakeKybRead(store, null);

		expect(await download(store, { kind: "member", tenantSlug: TENANT_SLUG }, FILE_A, read)).toStrictEqual({
			documentId: FILE_A,
			scanStatus: "CLEAN",
			downloadUrl: `https://files.test/${FILE_A}?disposition=attachment`,
			expiresAt: epochMs(NOW + 1),
		});
		await download(store, { kind: "admin", tenantId: TENANT_ID }, FILE_A, read);
		expect(read.evidenceReads.map((entry) => [entry.reader, entry.actor.tenantId])).toStrictEqual([
			["member", TENANT_ID],
			["admin", TENANT_ID],
		]);
	});

	it("answers one not found for a file that is not part of the active evidence", async () => {
		const store = new TenancyStore();
		seedUploads(store);

		await expect(download(store, { kind: "admin", tenantId: TENANT_ID }, FILE_B)).rejects.toThrow(
			new NotFoundError({ code: "KYB_DOCUMENT_NOT_FOUND", message: "Document not found" }),
		);
	});
});

describe("PreviewOnboardingInviteHandler", () => {
	function preview(invite: OnboardingInviteView | null): ReturnType<PreviewOnboardingInviteHandler["execute"]> {
		return new PreviewOnboardingInviteHandler(new FakeKybRead(new TenancyStore(), invite), new FakeAccounts(), new FakeInviteTokens(), CLOCK).execute(
			new PreviewOnboardingInviteQuery(anonymousActor(), { token: RAW_TOKEN }),
		);
	}

	it("shows the pending invite's business and whether its address has an account", async () => {
		expect(await preview({ ...ACCEPTED_INVITE, status: "PENDING" })).toStrictEqual({
			email: "owner@kopi.example",
			businessName: "Kopi & Co",
			city: "KUALA_LUMPUR",
			expiresAt: ACCEPTED_INVITE.expiresAt,
			hasExistingAccount: true,
		});
	});

	it("refuses an unknown or used token, and an expired invite", async () => {
		await expect(preview(ACCEPTED_INVITE)).rejects.toBeInstanceOf(NotFoundError);
		await expect(preview({ ...ACCEPTED_INVITE, status: "PENDING", expiresAt: NOW })).rejects.toBeInstanceOf(MerchantInviteExpiredError);
	});
});

describe("onboarding document uploads", () => {
	function handlers(
		store: TenancyStore,
		invite: OnboardingInviteView | null = ACCEPTED_INVITE,
	): {
		readonly files: FakeKybFiles;
		readonly requestOne: RequestOnboardingDocumentUploadHandler;
		readonly requestMany: RequestOnboardingDocumentUploadsHandler;
		readonly completeOne: CompleteOnboardingDocumentUploadHandler;
		readonly completeMany: CompleteOnboardingDocumentUploadsHandler;
		readonly status: GetOnboardingDocumentStatusHandler;
	} {
		const read = new FakeKybRead(store, invite);
		const files = new FakeKybFiles(store);
		const tokens = new FakeInviteTokens();
		return {
			files,
			requestOne: new RequestOnboardingDocumentUploadHandler(read, files, tokens, CLOCK),
			requestMany: new RequestOnboardingDocumentUploadsHandler(read, files, tokens, CLOCK),
			completeOne: new CompleteOnboardingDocumentUploadHandler(read, files, tokens, CLOCK),
			completeMany: new CompleteOnboardingDocumentUploadsHandler(read, files, tokens, CLOCK),
			status: new GetOnboardingDocumentStatusHandler(read, files, tokens, CLOCK),
		};
	}

	it("issues upload tickets as the merchant who accepted the invite, one or several", async () => {
		const { files, requestOne, requestMany } = handlers(new TenancyStore());

		await requestOne.execute(new RequestOnboardingDocumentUploadCommand(anonymousActor(), { token: RAW_TOKEN, ...UPLOAD }));
		const batch = await requestMany.execute(
			new RequestOnboardingDocumentUploadsCommand(anonymousActor(), { token: RAW_TOKEN, files: [UPLOAD, { ...UPLOAD, fileName: "tax.pdf" }] }),
		);

		expect(batch.uploads).toHaveLength(2);
		expect(files.tickets.map((ticket) => [ticket.uploaderUserId, ticket.tenantId, ticket.upload.fileName])).toStrictEqual([
			[OWNER_ID, TENANT_ID, "ssm.pdf"],
			[OWNER_ID, TENANT_ID, "ssm.pdf"],
			[OWNER_ID, TENANT_ID, "tax.pdf"],
		]);
	});

	it("completes only the onboarding's own uploads, checking every id before completing any", async () => {
		const store = new TenancyStore();
		seedUploads(store);
		const { files, completeOne, completeMany } = handlers(store);

		await completeOne.execute(new CompleteOnboardingDocumentUploadCommand(anonymousActor(), { token: RAW_TOKEN, fileId: FILE_A, checksumSha256: CHECKSUM }));
		expect(
			await completeMany.execute(
				new CompleteOnboardingDocumentUploadsCommand(anonymousActor(), { token: RAW_TOKEN, completions: [{ fileId: FILE_A, checksumSha256: CHECKSUM }] }),
			),
		).toStrictEqual({ fileIds: [FILE_A] });
		await expect(
			completeMany.execute(
				new CompleteOnboardingDocumentUploadsCommand(anonymousActor(), {
					token: RAW_TOKEN,
					completions: [
						{ fileId: FILE_A, checksumSha256: CHECKSUM },
						{ fileId: FILE_B, checksumSha256: CHECKSUM },
					],
				}),
			),
		).rejects.toBeInstanceOf(NotFoundError);
		await expect(
			completeOne.execute(
				new CompleteOnboardingDocumentUploadCommand(anonymousActor(), { token: RAW_TOKEN, fileId: "0199a1b2-0000-7000-8000-0000000000ff", checksumSha256: CHECKSUM }),
			),
		).rejects.toBeInstanceOf(NotFoundError);
		expect(files.completed.map((completion) => completion.fileId)).toStrictEqual([FILE_A, FILE_A]);
	});

	it("reports the scan status of the onboarding's own uploads only", async () => {
		const store = new TenancyStore();
		seedUploads(store);

		const status = await handlers(store).status.execute(new GetOnboardingDocumentStatusQuery(anonymousActor(), { token: RAW_TOKEN, fileIds: [FILE_A, FILE_B] }));

		expect(status.documents).toStrictEqual([{ id: FILE_A, fileName: "certificate.pdf", mimeType: "application/pdf", sizeBytes: 1024, scanStatus: "CLEAN", uploadedAt: NOW }]);
	});

	it.each<[string, OnboardingInviteView | null]>([
		["an unknown token", null],
		["an invite nobody accepted", { ...ACCEPTED_INVITE, acceptedByUserId: null }],
		["a window already used", { ...ACCEPTED_INVITE, documentsSubmittedAt: NOW }],
	])("refuses %s with the same closed answer", async (_case, invite) => {
		await expect(
			handlers(new TenancyStore(), invite).requestOne.execute(new RequestOnboardingDocumentUploadCommand(anonymousActor(), { token: RAW_TOKEN, ...UPLOAD })),
		).rejects.toBeInstanceOf(OnboardingDocumentsClosedError);
	});
});

describe("SubmitOnboardingDocumentsHandler", () => {
	function submit(store: TenancyStore): ReturnType<SubmitOnboardingDocumentsHandler["execute"]> {
		return new SubmitOnboardingDocumentsHandler(store.uow, new FakeKybRead(store, ACCEPTED_INVITE), new FakeInviteTokens(), CLOCK).execute(
			new SubmitOnboardingDocumentsCommand(anonymousActor(), { token: RAW_TOKEN, documentFileIds: [FILE_A] }),
		);
	}

	function acceptedInvite(store: TenancyStore): void {
		store.seedInvitation(RAW_TOKEN, { kind: "PLATFORM_ONBOARDING", status: "ACCEPTED", intendedRole: "OWNER", acceptedByUserId: OWNER_ID, acceptedAt: NOW });
	}

	it("consumes the window, replaces the evidence and audits it as the accepting merchant", async () => {
		const store = new TenancyStore();
		store.seedVerification("PENDING");
		seedUploads(store);
		acceptedInvite(store);

		expect(await submit(store)).toStrictEqual({ success: true });
		expect(store.evidence.get(TENANT_ID)).toStrictEqual([FILE_A]);
		expect(store.audit).toMatchObject([{ action: "merchant.kyb_submitted", actorUserId: OWNER_ID, metadata: { source: "onboarding" } }]);
		expect([...store.invitations.values()].map((invitation) => invitation.pendingChange?.kind)).toStrictEqual(["documents_submitted"]);
	});

	it("refuses when another submission consumed the window first, and when the merchant profile is gone", async () => {
		await expect(submit(new TenancyStore())).rejects.toBeInstanceOf(OnboardingDocumentsClosedError);

		const noProfile = new TenancyStore();
		acceptedInvite(noProfile);
		await expect(submit(noProfile)).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe("ReconcileKybOnFileVerdict", () => {
	const handler = new ReconcileKybOnFileVerdict();

	function verdict(tenantId: string | null, category: "MERCHANT_KYB" | "REWARD_IMAGE" = "MERCHANT_KYB", at: EpochMs = NOW): FileVerdictReached {
		return new FileVerdictReached(at, FILE_A, category, tenantId, OWNER_ID, "QUARANTINED", null);
	}

	it("accepts only KYB verdicts", () => {
		expect(handler.accepts(verdict(TENANT_ID))).toBe(true);
		expect(handler.accepts(verdict(TENANT_ID, "REWARD_IMAGE"))).toBe(false);
	});

	it("re-derives the review from its evidence's scans: infected evidence needs the merchant's action", async () => {
		const store = new TenancyStore();
		store.seedVerification("PENDING");
		store.seedFile({ id: FILE_A, scanStatus: "INFECTED" });
		store.evidence.set(TENANT_ID, [FILE_A]);

		await handler.handle(verdict(TENANT_ID), store.scope);

		expect(store.verifications.get(TENANT_ID)?.currentStatus).toBe("ACTION_REQUIRED");
	});

	it("ignores a verdict with no tenant, and a tenant with no merchant profile", async () => {
		const store = new TenancyStore();

		await handler.handle(verdict(null), store.scope);
		await handler.handle(verdict(TENANT_ID), store.scope);

		expect(store.verifications.size).toBe(0);
	});
});
