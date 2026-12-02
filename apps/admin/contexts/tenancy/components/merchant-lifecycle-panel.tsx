"use client";

import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { Can, useAbility } from "@workspace/client/lib/contexts/authorization";
import { useAuth } from "@workspace/client/lib/contexts/identity";
import {
	abilityAllowsCapability,
	PERMISSION,
	TENANT_LIFECYCLE,
	TENANT_LIFECYCLE_TEXT_MAX_LENGTH,
	type CapabilitySlug,
	type TenantLifecycleResponse,
	type TenantSuspensionAppealResponse,
} from "@workspace/shared";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { Textarea } from "@workspace/ui/components/textarea";
import { toastMessage } from "@workspace/ui/components/toast";
import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { toastMutationError } from "@/lib/api/mutation-error";
import { TENANT_APPEAL_STATUS_LABELS, TENANT_LIFECYCLE_STATE_LABELS } from "@/lib/data-table/enum-filter-options";
import { formatDateTime } from "@/lib/format/dates";
import { useSuperAdminStatus } from "@/lib/session/super-admin";

/** What a platform admin may do to the tenant in its current state. */
export type MerchantLifecycleAction = "suspend" | "reinstate" | null;

/** The suspension move the shared lifecycle table allows from `state` — the same table the API enforces. */
export function lifecycleActionFor(state: TenantLifecycleResponse["lifecycleState"]): MerchantLifecycleAction {
	if (TENANT_LIFECYCLE.can("suspend", state)) {
		return "suspend";
	}
	return TENANT_LIFECYCLE.can("reinstate", state) ? "reinstate" : null;
}

/** What a super admin may do about a ban in the tenant's current state. */
export type MerchantBanAction = "ban" | "unban" | null;

/** The ban move the shared lifecycle table allows from `state` — the same table the API enforces. */
export function banActionFor(state: TenantLifecycleResponse["lifecycleState"]): MerchantBanAction {
	if (TENANT_LIFECYCLE.can("ban", state)) {
		return "ban";
	}
	return TENANT_LIFECYCLE.can("unban", state) ? "unban" : null;
}

const BAN_COPY: Readonly<Record<Exclude<MerchantBanAction, null>, { readonly label: string; readonly field: string; readonly success: string }>> = {
	ban: {
		label: "Ban merchant",
		field: "Why is this merchant banned? Unlike a suspension, the merchant cannot appeal, and its pending appeal is closed.",
		success: "Merchant banned",
	},
	unban: { label: "Lift ban", field: "Why is the ban lifted? The merchant is active again.", success: "Ban lifted" },
};

const ACTION_COPY: Readonly<Record<Exclude<MerchantLifecycleAction, null>, { readonly label: string; readonly field: string; readonly success: string }>> = {
	suspend: { label: "Suspend merchant", field: "Why is this merchant suspended?", success: "Merchant suspended" },
	reinstate: { label: "Reinstate merchant", field: "Why is this merchant reinstated? (the merchant's pending appeal gets this answer)", success: "Merchant reinstated" },
};

/** The permission each lifecycle action's route requires (`POST /admin/merchants/:id/{suspend,reinstate}`). */
const ACTION_PERMISSION: Readonly<Record<Exclude<MerchantLifecycleAction, null>, CapabilitySlug>> = {
	suspend: PERMISSION.MERCHANT_ORG.SUSPEND,
	reinstate: PERMISSION.MERCHANT_ORG.REACTIVATE,
};

interface AppealRowProps {
	readonly tenantId: string;
	readonly appeal: TenantSuspensionAppealResponse;
}

/** One appeal; a pending one can be rejected with a note (accepting it is reinstating the merchant). */
function AppealRow({ tenantId, appeal }: AppealRowProps): React.JSX.Element {
	const { api } = useAuth();
	const queryClient = useQueryClient();
	const [note, setNote] = React.useState("");
	const reject = api.rewardsAdmin.rejectTenantAppeal.useMutation({
		onSuccess: async () => {
			setNote("");
			await queryClient.invalidateQueries({ queryKey: apiRouter.rewardsAdmin.getTenantLifecycle.scopeKey({ tenantId }) });
			toastMessage.success({ title: "Appeal rejected" });
		},
		onError: (error) => {
			toastMutationError("Could not reject the appeal", error);
		},
	});
	const { mutate: rejectAppeal } = reject;

	const handleNoteChange = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>): void => {
		setNote(event.target.value);
	}, []);

	const handleReject = React.useCallback((): void => {
		rejectAppeal({ tenantId, appealId: appeal.id, note: note.trim() });
	}, [appeal.id, note, rejectAppeal, tenantId]);

	return (
		<li className="space-y-2 rounded-lg border p-4" data-appeal-status={appeal.status}>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-sm font-medium text-foreground">
					{appeal.submittedBy?.fullName ?? "Former member"} · {formatDateTime(appeal.createdAt)}
				</p>
				<Badge variant={appeal.status === "PENDING" ? "secondary" : "outline"}>{TENANT_APPEAL_STATUS_LABELS[appeal.status]}</Badge>
			</div>
			<p className="text-sm whitespace-pre-wrap text-foreground">{appeal.message}</p>
			{appeal.reviewNote !== null ? (
				<p className="text-sm text-muted-foreground">
					Answer{appeal.reviewedAt === null ? "" : ` (${formatDateTime(appeal.reviewedAt)})`}: {appeal.reviewNote}
				</p>
			) : null}
			{appeal.status === "PENDING" ? (
				<Can I="REJECT" a="MERCHANT_ORG">
					<div className="space-y-2">
						<Textarea id={`appeal-note-${appeal.id}`} label="Rejection note" value={note} onChange={handleNoteChange} maxLength={TENANT_LIFECYCLE_TEXT_MAX_LENGTH} />
						<Button type="button" variant="outline" onClick={handleReject} disabled={reject.isPending || note.trim().length === 0}>
							Reject appeal
						</Button>
					</div>
				</Can>
			) : null}
		</li>
	);
}

interface MerchantBanSectionProps {
	readonly tenantId: string;
	readonly action: Exclude<MerchantBanAction, null>;
	readonly onDone: (title: string) => Promise<void>;
}

/** The super admin's ban / lift-ban control: a reason, then the action (the API refuses anyone else). */
function MerchantBanSection({ tenantId, action, onDone }: MerchantBanSectionProps): React.JSX.Element {
	const { api } = useAuth();
	const [reason, setReason] = React.useState("");
	const onSuccess = React.useCallback(async (): Promise<void> => {
		setReason("");
		await onDone(BAN_COPY[action].success);
	}, [action, onDone]);
	const ban = api.rewardsAdmin.banTenant.useMutation({
		onSuccess,
		onError: (error) => {
			toastMutationError("Could not ban the merchant", error);
		},
	});
	const unban = api.rewardsAdmin.unbanTenant.useMutation({
		onSuccess,
		onError: (error) => {
			toastMutationError("Could not lift the ban", error);
		},
	});
	const { mutate: banTenant } = ban;
	const { mutate: unbanTenant } = unban;

	const handleReasonChange = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>): void => {
		setReason(event.target.value);
	}, []);
	const handleAction = React.useCallback((): void => {
		const input = { tenantId, reason: reason.trim() };
		if (action === "ban") {
			banTenant(input);
		} else {
			unbanTenant(input);
		}
	}, [action, banTenant, reason, tenantId, unbanTenant]);

	return (
		<section className="space-y-2 border-t pt-6">
			<h3 className="text-sm font-semibold text-foreground">Ban (super admin)</h3>
			<Textarea id="merchant-ban-reason" label={BAN_COPY[action].field} value={reason} onChange={handleReasonChange} maxLength={TENANT_LIFECYCLE_TEXT_MAX_LENGTH} />
			<Button
				type="button"
				variant={action === "ban" ? "destructive" : "default"}
				onClick={handleAction}
				disabled={ban.isPending || unban.isPending || reason.trim().length === 0}>
				{BAN_COPY[action].label}
			</Button>
		</section>
	);
}

interface MerchantSuspensionSectionProps {
	readonly tenantId: string;
	readonly action: Exclude<MerchantLifecycleAction, null>;
	readonly onDone: (title: string) => Promise<void>;
}

/** The suspend / reinstate control the merchant's state allows: a reason, then the action. */
function MerchantSuspensionSection({ tenantId, action, onDone }: MerchantSuspensionSectionProps): React.JSX.Element {
	const { api } = useAuth();
	const [reason, setReason] = React.useState("");
	// Each move says what it did, whatever the section shows by the time it answers.
	const finish = React.useCallback(
		async (title: string): Promise<void> => {
			setReason("");
			await onDone(title);
		},
		[onDone],
	);
	const suspend = api.rewardsAdmin.suspendTenant.useMutation({
		onSuccess: () => finish(ACTION_COPY.suspend.success),
		onError: (error) => {
			toastMutationError("Could not suspend the merchant", error);
		},
	});
	const reinstate = api.rewardsAdmin.reinstateTenant.useMutation({
		onSuccess: () => finish(ACTION_COPY.reinstate.success),
		onError: (error) => {
			toastMutationError("Could not reinstate the merchant", error);
		},
	});
	const { mutate: suspendTenant } = suspend;
	const { mutate: reinstateTenant } = reinstate;

	const handleReasonChange = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>): void => {
		setReason(event.target.value);
	}, []);
	const handleAction = React.useCallback((): void => {
		const input = { tenantId, reason: reason.trim() };
		if (action === "suspend") {
			suspendTenant(input);
		} else {
			reinstateTenant(input);
		}
	}, [action, reason, reinstateTenant, suspendTenant, tenantId]);

	return (
		<div className="space-y-2">
			<Textarea id="merchant-lifecycle-reason" label={ACTION_COPY[action].field} value={reason} onChange={handleReasonChange} maxLength={TENANT_LIFECYCLE_TEXT_MAX_LENGTH} />
			<Button
				type="button"
				variant={action === "suspend" ? "destructive" : "default"}
				onClick={handleAction}
				disabled={suspend.isPending || reinstate.isPending || reason.trim().length === 0}>
				{ACTION_COPY[action].label}
			</Button>
		</div>
	);
}

export interface MerchantLifecyclePanelProps {
	readonly lifecycle: TenantLifecycleResponse;
}

/**
 * The merchant's lifecycle: its state, current suspension or ban, the suspend / reinstate action its
 * state allows (`SUSPEND` / `REACTIVATE MERCHANT_ORG`), the ban / lift-ban action (super admin only), and its
 * suspension appeals.
 */
export const MerchantLifecyclePanel = React.forwardRef<HTMLDivElement, MerchantLifecyclePanelProps>(function MerchantLifecyclePanel({ lifecycle }, ref): React.JSX.Element {
	const queryClient = useQueryClient();
	const action = lifecycleActionFor(lifecycle.lifecycleState);
	const banAction = banActionFor(lifecycle.lifecycleState);
	const { isSuperAdmin } = useSuperAdminStatus();
	const ability = useAbility();

	const refresh = React.useCallback(
		async (title: string): Promise<void> => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: apiRouter.rewardsAdmin.getTenantLifecycle.scopeKey({ tenantId: lifecycle.tenantId }) }),
				queryClient.invalidateQueries({ queryKey: apiRouter.rewardsAdmin.getTenant.scopeKey({ tenantId: lifecycle.tenantId }) }),
				queryClient.invalidateQueries({ queryKey: apiRouter.rewardsAdmin.listTenants.scopeKey(undefined) }),
			]);
			toastMessage.success({ title });
		},
		[lifecycle.tenantId, queryClient],
	);

	return (
		<div ref={ref}>
			<Card>
				<CardHeader>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<CardTitle className="text-lg">Lifecycle</CardTitle>
						<Badge variant={lifecycle.lifecycleState === "ACTIVE" ? "default" : "secondary"}>{TENANT_LIFECYCLE_STATE_LABELS[lifecycle.lifecycleState]}</Badge>
					</div>
					<CardDescription>
						A suspended merchant keeps only its lifecycle pages: it can read its status and appeal, nothing else. A banned merchant cannot appeal, and its rewards leave the
						marketplace.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-6">
					{lifecycle.suspension !== null ? (
						<p className="text-sm text-foreground">
							Suspended {formatDateTime(lifecycle.suspension.suspendedAt)}
							{lifecycle.suspension.reason === null ? "" : `: ${lifecycle.suspension.reason}`}
						</p>
					) : null}
					{lifecycle.ban !== null ? (
						<p className="text-sm text-foreground">
							Banned {formatDateTime(lifecycle.ban.bannedAt)}
							{lifecycle.ban.reason === null ? "" : `: ${lifecycle.ban.reason}`}
						</p>
					) : null}
					{lifecycle.deletionGraceEndsAt !== null ? (
						<p className="text-sm text-muted-foreground">The owner can cancel the deletion until {formatDateTime(lifecycle.deletionGraceEndsAt)}.</p>
					) : null}

					{action !== null && abilityAllowsCapability(ability, ACTION_PERMISSION[action]) ? (
						<MerchantSuspensionSection key={action} tenantId={lifecycle.tenantId} action={action} onDone={refresh} />
					) : null}

					{banAction !== null && isSuperAdmin ? <MerchantBanSection key={banAction} tenantId={lifecycle.tenantId} action={banAction} onDone={refresh} /> : null}

					<section className="space-y-3">
						<h3 className="text-sm font-semibold text-foreground">Appeals</h3>
						{lifecycle.appeals.length === 0 ? (
							<p className="text-sm text-muted-foreground">No appeals.</p>
						) : (
							<ul className="space-y-3">
								{lifecycle.appeals.map((appeal) => (
									<AppealRow key={appeal.id} tenantId={lifecycle.tenantId} appeal={appeal} />
								))}
							</ul>
						)}
					</section>
				</CardContent>
			</Card>
		</div>
	);
});
