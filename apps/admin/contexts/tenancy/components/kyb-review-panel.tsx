"use client";

import { initialDataOption, readPaginatedTotal } from "@workspace/client/lib/api/envelope";
import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { useAuth } from "@workspace/client/lib/contexts/identity";
import { Can } from "@workspace/client/lib/contexts/authorization";
import { AccessRestrictedNotice } from "@/components/common/access-restricted-notice";
import { KYB_MERCHANT_LOADING_LABELS, KYB_QUEUE_LOADING_LABELS } from "@/components/loading/loading-labels";
import { KybMerchantCardSkeleton, KybQueueItemsSkeleton } from "@/components/loading/merchant-skeletons";
import type { MerchantKybDocumentPreviewState } from "@workspace/client/lib/contexts/tenancy/kyb/document-preview-dialog";
import MerchantKybDocumentPreviewDialogClientOnly from "@workspace/client/lib/contexts/tenancy/kyb/document-preview-dialog.client-only";
import { openExternalDocument } from "@workspace/client/lib/contexts/tenancy/kyb/document-utils";
import { triggerBrowserDownload } from "@workspace/client/lib/storage/browser-download";
import { MerchantKybStoredDocumentList } from "@workspace/client/lib/contexts/tenancy/kyb/stored-document-list";
import type {
	AdminKybUpdateInput,
	AdminMerchantDetailResponse,
	Envelope,
	FileDownloadDisposition,
	JsonObject,
	KybStatus,
	MerchantKybDocumentRecord,
	MerchantTenantResponse,
	LocationResponse,
	LocationStatus,
} from "@workspace/shared";
import { EpochMsSchema, JsonPrimitiveSchema, MerchantTenantResponseSchema, nowEpochMs } from "@workspace/shared";
import { z } from "zod";
import { Badge } from "@workspace/ui/components/badge";
import { buttonVariants } from "@workspace/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { Separator } from "@workspace/ui/components/separator";
import { SkeletonRegion } from "@workspace/ui/components/skeleton-region";
import { toastMessage } from "@workspace/ui/components/toast";
import { cn } from "@workspace/ui/lib/core/utils";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, Clock, MapPin, User } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { PENDING_KYB_MERCHANTS_QUERY } from "@/contexts/tenancy/lib/kyb-review";
import { toastMutationError } from "@/lib/api/mutation-error";
import { KYB_STATUS_LABELS } from "@/lib/data-table/enum-filter-options";
import { kybDocumentScanDisplay } from "@/contexts/tenancy/lib/kyb-document-scan";
import { formatDateTime } from "@/lib/format/dates";
import { pilotCityLabel } from "@/lib/format/pilot-city";
import { buildKybUpdate, KybReviewFieldKeySchema, type KybReviewDecision } from "@/contexts/tenancy/lib/kyb-review-form";
import { ROUTES } from "@/lib/routes";

import { KybReviewDecisionForm } from "./kyb-review-decision-form";
import { MerchantPicker } from "./merchant-picker";
import { KYB_REVIEW_URL_STATE } from "@/lib/url-state/selection";
import { useUrlState } from "@workspace/client/lib/url-state/use-url-state";

/** How often the detail refetches while an uploaded document is still being virus-scanned. */
const DOCUMENT_SCAN_POLL_MS = 5_000;

const KYB_FIELD_LABELS: Readonly<Record<string, string>> = {
	registrationNo: "SSM / registration number",
	taxId: "Tax ID",
	documentType: "Document type",
	verifiedBy: "Verified by",
	rejectionReason: "Rejection reason",
	reviewedAt: "Reviewed at",
	submittedAt: "Submitted at",
	reviewNotes: "Review notes",
};

/** Payload keys shown in the decision form (or as documents) rather than as read-only fields. */
const DISPLAY_EXCLUDED_KYB_KEYS: readonly string[] = [...KybReviewFieldKeySchema.options, "documents"];

function formatKybFieldLabel(key: string): string {
	return KYB_FIELD_LABELS[key] ?? key.replace(/([A-Z])/g, " $1").replace(/^./, (char) => char.toUpperCase());
}

function formatKybDisplayValue(key: string, rawValue: string): string {
	if ((key === "reviewedAt" || key === "submittedAt") && rawValue.length > 0) {
		const asEpoch = EpochMsSchema.safeParse(Number(rawValue));
		if (asEpoch.success) {
			return formatDateTime(asEpoch.data);
		}
	}
	return rawValue;
}

function formatJsonFieldValue(value: JsonObject[string]): string {
	const asString = z.string().safeParse(value);
	if (asString.success) {
		return asString.data;
	}
	const asPrimitive = JsonPrimitiveSchema.safeParse(value);
	if (asPrimitive.success && asPrimitive.data !== null) {
		return String(asPrimitive.data);
	}
	return JSON.stringify(value);
}

function kybStatusVariant(status: KybStatus): "default" | "secondary" | "outline" | "destructive-light" {
	if (status === "APPROVED") {
		return "default";
	}
	if (status === "REJECTED" || status === "ACTION_REQUIRED") {
		return "destructive-light";
	}
	return "outline";
}

function locationStatusLabel(status: LocationStatus): string {
	if (status === "PENDING_APPROVAL") {
		return "Pending review";
	}
	if (status === "REJECTED") {
		return "Rejected";
	}
	if (status === "INACTIVE") {
		return "Inactive";
	}
	return "Active";
}

function locationStatusVariant(status: LocationStatus): "default" | "secondary" | "outline" | "destructive-light" {
	if (status === "ACTIVE") {
		return "default";
	}
	if (status === "REJECTED") {
		return "destructive-light";
	}
	if (status === "PENDING_APPROVAL") {
		return "outline";
	}
	return "secondary";
}

/** Says a document has no file to show yet: still being scanned, or the scan rejected it. */
function toastDocumentUnavailable(): void {
	toastMessage.error({ title: "Document unavailable", description: "This document is still scanning or was rejected." });
}

/** Says a document action failed, with the API's own reason (a document's request rejects with the API's error). */
function documentFailureToast(title: string): (error: Error) => void {
	return (error: Error): void => {
		toastMessage.error({ title, description: error.message });
	};
}

interface DetailFieldProps {
	readonly label: string;
	readonly value: string | null;
	readonly mono?: boolean;
	readonly className?: string;
}

function DetailField({ label, value, mono = false, className }: DetailFieldProps): React.JSX.Element {
	const displayValue = value !== null && value.length > 0 ? value : "—";

	return (
		<div className={cn("grid min-w-0 gap-1", className)}>
			<p className="text-xs font-medium text-muted-foreground">{label}</p>
			<p className={cn("text-sm [overflow-wrap:anywhere] break-words", mono ? "font-mono text-xs" : undefined)}>{displayValue}</p>
		</div>
	);
}

interface MerchantQueueItemProps {
	readonly merchant: MerchantTenantResponse;
	readonly selected: boolean;
	readonly onSelect: (tenantId: string) => void;
}

function MerchantQueueItem({ merchant, selected, onSelect }: MerchantQueueItemProps): React.JSX.Element {
	const handleClick = React.useCallback(
		function handleClick(): void {
			onSelect(merchant.id);
		},
		[merchant.id, onSelect],
	);

	return (
		<button
			type="button"
			onClick={handleClick}
			className={cn(
				"flex w-full min-w-0 flex-col gap-2 rounded-xl border px-3 py-3 text-left transition-colors",
				selected ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
			)}>
			<div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
				<p className="min-w-0 text-sm font-medium break-words">{merchant.businessName}</p>
				<Badge className="shrink-0 self-start" variant={kybStatusVariant(merchant.kybStatus)}>
					{KYB_STATUS_LABELS[merchant.kybStatus]}
				</Badge>
			</div>
			<p className="text-xs text-muted-foreground">
				{pilotCityLabel(merchant.city)} · {merchant.category}
			</p>
		</button>
	);
}

export interface KybReviewPanelProps {
	/** The API's own envelope (real pagination meta) of the pending KYB queue, prefetched on the server. */
	readonly initialPendingMerchants?: Envelope<MerchantTenantResponse[]> | undefined;
}

interface KybMerchantDecisionProps {
	readonly merchant: AdminMerchantDetailResponse;
	readonly isSaving: boolean;
	readonly onSubmit: (tenantId: string, update: AdminKybUpdateInput) => void;
}

/** The review decision for the merchant on screen: a decision becomes that merchant's KYB update, stamped now. */
function KybMerchantDecision({ merchant, isSaving, onSubmit }: KybMerchantDecisionProps): React.JSX.Element {
	const handleSubmitReview = React.useCallback(
		(decision: KybReviewDecision): void => {
			onSubmit(merchant.id, buildKybUpdate(merchant.kybFields, decision, nowEpochMs()));
		},
		[merchant, onSubmit],
	);
	return <KybReviewDecisionForm kybStatus={merchant.kybStatus} kybFields={merchant.kybFields} isSaving={isSaving} onSubmitReview={handleSubmitReview} />;
}

/**
 * KYB verification queue. The merchant open in the side panel is
 * `?tenantId=` (lib/url-state/selection) — derived from the URL on every
 * render, so a shared link, a reload and back/forward all show the same
 * merchant, and there is no second copy to keep in sync.
 */
export default function KybReviewPanel({ initialPendingMerchants }: KybReviewPanelProps): React.JSX.Element {
	const { api } = useAuth();
	const queryClient = useQueryClient();

	const [selection, updateSelection] = useUrlState(KYB_REVIEW_URL_STATE);
	const tenantId: string = selection.tenantId ?? "";
	const [documentPreview, setDocumentPreview] = React.useState<MerchantKybDocumentPreviewState | null>(null);

	const pendingMerchantsQuery = api.rewardsAdmin.listTenants.useQuery(PENDING_KYB_MERCHANTS_QUERY, initialDataOption(initialPendingMerchants));

	const merchantDetailQuery = api.rewardsAdmin.getTenant.useQuery(
		{ tenantId },
		{
			enabled: tenantId.length > 0,
			refetchInterval: (query): number | false => {
				const documents = query.state.data?.data.documents ?? [];
				const hasPending = documents.some((document) => document.scanStatus === "SCANNING");
				return hasPending ? DOCUMENT_SCAN_POLL_MS : false;
			},
		},
	);

	const merchant = merchantDetailQuery.data?.data ?? null;

	const invalidateMerchantQueries = React.useCallback(
		async (targetTenantId: string): Promise<void> => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: apiRouter.rewardsAdmin.getTenant.scopeKey({ tenantId: targetTenantId }) }),
				// Every merchant list (the pending queue and the "all merchants" list alike).
				queryClient.invalidateQueries({ queryKey: apiRouter.rewardsAdmin.listTenants.scopeKey(undefined) }),
			]);
		},
		[queryClient],
	);

	// Documents are listed only for the merchant open in the panel, so `tenantId` is always that merchant's here.
	// The API answers no URL (`null`) for a document still being scanned, or one the scan rejected.
	const fetchMerchantDocumentUrl = React.useCallback(
		async (document: MerchantKybDocumentRecord, disposition: FileDownloadDisposition): Promise<string | null> => {
			const response = await api.rewardsAdmin.downloadTenantDocument.fetchOrThrow({ tenantId, documentId: document.id, disposition });
			return response.data.downloadUrl;
		},
		[api, tenantId],
	);

	const handleViewDocument = React.useCallback(
		(document: MerchantKybDocumentRecord): void => {
			void Promise.all([fetchMerchantDocumentUrl(document, "inline"), fetchMerchantDocumentUrl(document, "attachment")]).then(([viewUrl, downloadUrl]): void => {
				if (viewUrl === null || downloadUrl === null) {
					toastDocumentUnavailable();
					return;
				}
				setDocumentPreview({ fileName: document.fileName, mimeType: document.mimeType, viewUrl, downloadUrl });
			}, documentFailureToast("Preview failed"));
		},
		[fetchMerchantDocumentUrl],
	);

	const handleDownloadDocument = React.useCallback(
		(document: MerchantKybDocumentRecord): void => {
			void fetchMerchantDocumentUrl(document, "attachment").then((downloadUrl): void => {
				if (downloadUrl === null) {
					toastDocumentUnavailable();
					return;
				}
				triggerBrowserDownload(downloadUrl, document.fileName);
			}, documentFailureToast("Download failed"));
		},
		[fetchMerchantDocumentUrl],
	);

	const handleViewDocumentSource = React.useCallback(
		(document: MerchantKybDocumentRecord): void => {
			void fetchMerchantDocumentUrl(document, "inline").then((viewUrl): void => {
				if (viewUrl === null) {
					toastDocumentUnavailable();
					return;
				}
				openExternalDocument(viewUrl);
			}, documentFailureToast("View source failed"));
		},
		[fetchMerchantDocumentUrl],
	);

	const handleCloseDocumentPreview = React.useCallback(function handleCloseDocumentPreview(): void {
		setDocumentPreview(null);
	}, []);

	const updateKyb = api.rewardsAdmin.updateKyb.useMutation({
		onSuccess: async (_data, variables) => {
			toastMessage.success({ title: "KYB updated", description: "Merchant verification status saved." });
			await invalidateMerchantQueries(variables.tenantId);
		},
		onError: (error) => {
			toastMutationError("KYB update failed", error);
		},
	});

	const pendingMerchants = pendingMerchantsQuery.data?.data ?? [];
	// The server's count of every pending merchant — the queue shows only its first page.
	const pendingTotal: number = readPaginatedTotal(pendingMerchantsQuery.data?.meta);

	const handleMerchantSelect = React.useCallback(
		function handleMerchantSelect(value: string | null): void {
			// A cleared picker clears the selection; anything else must be a merchant id.
			const parsed = MerchantTenantResponseSchema.shape.id.safeParse(value);
			updateSelection({ tenantId: parsed.success ? parsed.data : undefined });
		},
		[updateSelection],
	);

	const handleSubmitReview = React.useCallback(
		function handleSubmitReview(reviewedTenantId: string, update: AdminKybUpdateInput): void {
			updateKyb.mutate({ tenantId: reviewedTenantId, ...update });
		},
		[updateKyb],
	);

	return (
		<div className="mx-auto flex w-full max-w-10xl min-w-0 flex-col gap-6">
			<header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
				<div>
					<h1 className="text-2xl font-semibold tracking-tight">KYB review</h1>
					<p className="text-sm text-muted-foreground">Review merchant business details, verification documents, and approval status.</p>
				</div>
				<Link href={ROUTES.merchants.list} className={buttonVariants({ variant: "outline" })}>
					View all merchants
				</Link>
			</header>

			<div className="grid min-w-0 gap-6 xl:grid-cols-[18rem_minmax(0,1fr)]">
				<Card className="h-fit">
					<CardHeader>
						<CardTitle className="text-base">Pending queue</CardTitle>
						<CardDescription>
							{pendingTotal} merchant{pendingTotal === 1 ? "" : "s"} awaiting verification
							{pendingTotal > pendingMerchants.length ? ` — showing the oldest ${String(pendingMerchants.length)}` : ""}
						</CardDescription>
					</CardHeader>
					<CardContent className="grid gap-2">
						{pendingMerchantsQuery.isLoading ? (
							<SkeletonRegion labels={KYB_QUEUE_LOADING_LABELS} className="grid gap-2">
								<KybQueueItemsSkeleton />
							</SkeletonRegion>
						) : null}
						{!pendingMerchantsQuery.isLoading && pendingMerchants.length === 0 ? (
							<p className="text-sm text-muted-foreground">No merchants are currently pending KYB review.</p>
						) : null}
						{pendingMerchants.map((item) => (
							<MerchantQueueItem key={item.id} merchant={item} selected={item.id === tenantId} onSelect={handleMerchantSelect} />
						))}
					</CardContent>
				</Card>

				<div className="grid min-w-0 gap-6">
					<Card>
						<CardHeader>
							<CardTitle className="text-base">Select merchant</CardTitle>
							<CardDescription>Pick any merchant tenant to inspect or update KYB.</CardDescription>
						</CardHeader>
						<CardContent>
							<div className="space-y-2">
								<MerchantPicker id="kyb-merchant-select" label="Merchant tenant" value={tenantId} onChange={handleMerchantSelect} selectedName={merchant?.businessName} />
							</div>
						</CardContent>
					</Card>

					{tenantId.length === 0 ? (
						<Card>
							<CardContent className="py-10 text-center text-sm text-muted-foreground">Select a merchant to load KYB details.</CardContent>
						</Card>
					) : null}

					{tenantId.length > 0 && merchantDetailQuery.isLoading ? (
						<SkeletonRegion labels={KYB_MERCHANT_LOADING_LABELS}>
							<KybMerchantCardSkeleton />
						</SkeletonRegion>
					) : null}

					{tenantId.length > 0 && merchantDetailQuery.isError ? (
						<Card>
							<CardContent className="py-10 text-center text-sm text-destructive">Could not load merchant details. Check the tenant ID and try again.</CardContent>
						</Card>
					) : null}

					{merchant !== null ? (
						<>
							<Card>
								<CardHeader>
									<div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
										<div className="min-w-0">
											<CardTitle className="break-words">{merchant.businessName}</CardTitle>
											<CardDescription className="break-words">{merchant.legalName ?? "Legal name not provided"}</CardDescription>
										</div>
										<div className="flex shrink-0 flex-wrap gap-2">
											<Badge variant={kybStatusVariant(merchant.kybStatus)}>{KYB_STATUS_LABELS[merchant.kybStatus]}</Badge>
											<Badge variant="secondary">{merchant.status}</Badge>
										</div>
									</div>
								</CardHeader>
								<CardContent className="grid min-w-0 gap-6">
									<div className="grid gap-4">
										<DetailField label="Tenant ID" value={merchant.id} mono />
										<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
											<DetailField label="Pilot city" value={pilotCityLabel(merchant.city)} />
											<DetailField label="Team members" value={String(merchant.memberCount)} />
											<DetailField label="Last updated" value={formatDateTime(merchant.updatedAt)} />
										</div>
									</div>

									<Separator />

									<div className="grid grid-cols-1 gap-8 xl:grid-cols-2 xl:gap-6">
										<div className="grid min-w-0 gap-4">
											<div className="flex items-center gap-2 text-sm font-medium">
												<Building2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
												Business profile
											</div>
											<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
												<DetailField label="Trading name" value={merchant.businessName} />
												<DetailField label="Legal name" value={merchant.legalName} />
												<DetailField label="Category" value={merchant.category} />
											</div>
										</div>

										<div className="grid min-w-0 gap-4">
											<div className="flex items-center gap-2 text-sm font-medium">
												<User className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
												Contact & owner
											</div>
											<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
												<DetailField className="md:col-span-2" label="Contact email" value={merchant.contactEmail} mono />
												<DetailField label="Contact phone" value={merchant.contactPhone} />
												<DetailField label="Owner name" value={merchant.ownerFullName} />
												<DetailField className="md:col-span-2" label="Owner email" value={merchant.ownerEmail} mono />
											</div>
										</div>
									</div>

									<Separator />

									<div className="grid min-w-0 gap-4">
										<div className="flex items-center gap-2 text-sm font-medium">
											<MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
											Store locations
										</div>
										{merchant.locations.length === 0 ? (
											<p className="text-sm text-muted-foreground">No store locations have been submitted yet.</p>
										) : (
											<div className="grid gap-4">
												{merchant.locations.map((location: LocationResponse) => (
													<div key={location.id} className="rounded-lg border border-border p-4">
														<div className="flex flex-wrap items-center gap-2">
															<p className="font-medium text-foreground">{location.name}</p>
															{location.isPrimary ? <Badge variant="secondary">Primary</Badge> : null}
															<Badge variant={locationStatusVariant(location.status)}>{locationStatusLabel(location.status)}</Badge>
														</div>
														<p className="mt-2 text-sm text-muted-foreground">{location.addressText ?? "No address provided"}</p>
														<div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
															{location.city !== null ? <span>{pilotCityLabel(location.city)}</span> : null}
															{location.contactPhone !== null && location.contactPhone.length > 0 ? <span>{location.contactPhone}</span> : null}
															<span className="font-mono">{location.code}</span>
														</div>
														{location.rejectionReason !== null && location.rejectionReason.length > 0 ? (
															<p className="mt-2 text-sm text-destructive">Rejection reason: {location.rejectionReason}</p>
														) : null}
													</div>
												))}
											</div>
										)}
									</div>

									<Separator />

									<div className="grid min-w-0 gap-4">
										<div className="flex items-center gap-2 text-sm font-medium">
											<MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
											Submitted verification data
										</div>
										{merchant.kybFields === null ? (
											<p className="text-sm text-muted-foreground">No KYB payload has been submitted yet.</p>
										) : (
											<div className="space-y-4">
												<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
													{Object.entries(merchant.kybFields)
														.filter(([key]) => !DISPLAY_EXCLUDED_KYB_KEYS.includes(key))
														.map(([key, value]) => (
															<DetailField
																key={key}
																label={formatKybFieldLabel(key)}
																value={formatKybDisplayValue(key, formatJsonFieldValue(value))}
																mono={key === "reviewedAt" || key === "submittedAt"}
															/>
														))}
												</div>
												{merchant.documents.length > 0 ? (
													<div className="space-y-2">
														<p className="text-sm font-medium">Uploaded documents</p>
														<ul aria-label="Document scan status" className="grid gap-2">
															{merchant.documents.map((document) => {
																const scan = kybDocumentScanDisplay(document.scanStatus);
																return (
																	<li key={document.id} className="flex flex-wrap items-center gap-2 text-sm">
																		<span className="min-w-0 break-all">{document.fileName}</span>
																		<Badge variant={scan.variant} title={scan.description}>
																			{scan.label}
																		</Badge>
																	</li>
																);
															})}
														</ul>
														<MerchantKybStoredDocumentList
															documents={merchant.documents}
															onView={handleViewDocument}
															onDownload={handleDownloadDocument}
															onViewSource={handleViewDocumentSource}
														/>
													</div>
												) : null}
											</div>
										)}
									</div>

									<div className="flex items-start gap-2 text-xs text-muted-foreground">
										<Clock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
										<span className="break-words">Onboarded {formatDateTime(merchant.createdAt)}</span>
									</div>
								</CardContent>
							</Card>

							{/* `PATCH /admin/merchants/:id/kyb` requires APPROVE on MERCHANT_ORG; viewing needs only LIST. */}
							<Can I="APPROVE" a="MERCHANT_ORG" passThrough>
								{({ isAllowed }): React.ReactNode =>
									isAllowed ? (
										<KybMerchantDecision
											key={`${merchant.id}-${String(merchant.updatedAt)}`}
											merchant={merchant}
											isSaving={updateKyb.isPending}
											onSubmit={handleSubmitReview}
										/>
									) : (
										<AccessRestrictedNotice description="Updating a merchant's KYB status requires the merchant tenant manage permission." />
									)
								}
							</Can>
						</>
					) : null}
				</div>
			</div>
			<MerchantKybDocumentPreviewDialogClientOnly preview={documentPreview} onClose={handleCloseDocumentPreview} />
		</div>
	);
}
