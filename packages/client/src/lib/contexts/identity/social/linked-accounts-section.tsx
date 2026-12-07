"use client";

// ============================================
// social/linked-accounts-section.tsx - the account's linked sign-in providers, on the security settings page (@kit/social-sign-in)
// ============================================
// Lists the provider accounts linked to the signed-in account (what the provider last reported, when it was linked and
// last used to sign in), links another (the provider's page, then back through the callback page), and unlinks one.
// Every change reloads the list's query scope; nothing is copied into local state. A deployment with no provider
// configured and nothing linked shows no section at all.

import { useQueryClient } from "@tanstack/react-query";
import { PLATFORM_DISPLAY_REGION, SOCIAL_PROVIDER_NAMES, type LinkedSocialIdentity, type SocialProvider } from "@workspace/shared";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogMedia, AlertDialogTitle } from "@workspace/ui/components/alert-dialog";
import { Button } from "@workspace/ui/components/button";
import { RelativeTime } from "@workspace/ui/components/relative-time";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { SkeletonRegion } from "@workspace/ui/components/skeleton-region";
import { toastMessage } from "@workspace/ui/components/toast";
import { formatEpochMs } from "@workspace/ui/lib/format/date-time";
import type { UiKitLabelsOverride } from "@workspace/ui/lib/labels/ui-kit-labels";
import { Link2Off } from "lucide-react";
import { useCallback, useMemo, useState, type JSX } from "react";

import { apiRouter } from "../../../api/endpoints";
import { resolveAuthErrorMessage } from "../../../api/error-messages";
import { catchCaught } from "../../../caught";
import { useAuth } from "../index";
import { SocialSignInButtons } from "../forms/social-sign-in-buttons";
import { useSocialLinkStart, useSocialProviders } from "../forms/use-social-sign-in";
import { LINKED_ACCOUNTS_LABELS } from "./linked-accounts-labels";

interface LinkedAccountRowProps {
	readonly identity: LinkedSocialIdentity;
	readonly onUnlink: (identity: LinkedSocialIdentity) => void;
}

/**
 * One linked provider account: which provider, who it reported, when it was linked and last used.
 *
 * **Design:** SRP — presentational; unlinking is the section's.
 */
function LinkedAccountRow({ identity, onUnlink }: LinkedAccountRowProps): JSX.Element {
	const unlink = useCallback((): void => {
		onUnlink(identity);
	}, [identity, onUnlink]);
	const reported = identity.email ?? identity.displayName;
	return (
		<li className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-start sm:justify-between" data-testid={`social-identity-${identity.id}`}>
			<div className="min-w-0 space-y-1">
				<p className="font-medium">{SOCIAL_PROVIDER_NAMES[identity.provider]}</p>
				{reported === null ? null : <p className="truncate text-sm text-muted-foreground">{reported}</p>}
				<dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
					<div className="flex gap-1">
						<dt className="text-muted-foreground">{LINKED_ACCOUNTS_LABELS.linked}:</dt>
						<dd>{formatEpochMs(identity.linkedAt, "dateTime", PLATFORM_DISPLAY_REGION)}</dd>
					</div>
					<div className="flex gap-1">
						<dt className="text-muted-foreground">{LINKED_ACCOUNTS_LABELS.lastSignIn}:</dt>
						<dd>
							{identity.lastSignInAt === null ? LINKED_ACCOUNTS_LABELS.neverSignedIn : <RelativeTime epochMs={identity.lastSignInAt} region={PLATFORM_DISPLAY_REGION} />}
						</dd>
					</div>
				</dl>
			</div>
			<Button type="button" size="sm" variant="outline" className="shrink-0" onClick={unlink} aria-label={LINKED_ACCOUNTS_LABELS.unlinkNamed(identity.provider)}>
				<Link2Off aria-hidden="true" />
				{LINKED_ACCOUNTS_LABELS.unlink}
			</Button>
		</li>
	);
}

/**
 * The security settings page's linked accounts: the list, linking another provider, and unlinking one.
 *
 * **How to use:** `<LinkedAccountsSection />` inside the settings grid (it renders its own `<section>`).
 * **Where to use:** the account's security settings (`SecuritySettingsPanel`).
 * **Design:** SRP — a smart section: it owns the list query and the unlink; the provider buttons and rows are
 * presentational. Returns nothing when the deployment offers no provider and nothing is linked.
 */
export function LinkedAccountsSection(): JSX.Element | null {
	const { api } = useAuth();
	const queryClient = useQueryClient();
	const providers = useSocialProviders();
	const startLinkWith = useSocialLinkStart();
	const identitiesQuery = api.auth.socialIdentities.useQuery(undefined, { retry: 1 });
	const unlinkMutation = api.auth.unlinkSocialIdentity.useMutation();
	const [toUnlink, setToUnlink] = useState<LinkedSocialIdentity | null>(null);
	const [pendingProvider, setPendingProvider] = useState<SocialProvider | null>(null);
	const [linkError, setLinkError] = useState<string | null>(null);

	const startLink = useCallback(
		(provider: SocialProvider): void => {
			setPendingProvider(provider);
			setLinkError(null);
			void catchCaught(startLinkWith(provider), (caught): void => {
				setLinkError(resolveAuthErrorMessage(caught));
				setPendingProvider(null);
			});
		},
		[startLinkWith],
	);
	const askToUnlink = useCallback(
		(identity: LinkedSocialIdentity): void => {
			unlinkMutation.reset();
			setToUnlink(identity);
		},
		[unlinkMutation],
	);
	// The dialog opens only through `setToUnlink` (it has no trigger of its own), so it reports nothing but closing.
	const closeUnlinkDialog = useCallback((): void => {
		setToUnlink(null);
	}, []);
	// Only while an identity is chosen is there anything to confirm (the dialog is closed otherwise).
	const confirmUnlink = useMemo(
		(): (() => void) | undefined =>
			toUnlink === null
				? undefined
				: (): void => {
						void catchCaught(
							unlinkMutation.mutateAsync({ identityId: toUnlink.id }).then(async (): Promise<void> => {
								setToUnlink(null);
								await queryClient.invalidateQueries({ queryKey: apiRouter.auth.socialIdentities.scopeKey(undefined) });
								toastMessage.success({ title: LINKED_ACCOUNTS_LABELS.unlinkedTitle });
							}),
							(): void => {
								// Shown in the dialog (unlinkMutation.error), which stays open.
							},
						);
					},
		[queryClient, toUnlink, unlinkMutation],
	);
	const unlinkDialogLabels = useMemo(
		(): UiKitLabelsOverride<"alertDialog"> => ({ confirm: LINKED_ACCOUNTS_LABELS.unlinkConfirm, loading: LINKED_ACCOUNTS_LABELS.unlinking }),
		[],
	);
	const loadingLabels = useMemo((): UiKitLabelsOverride<"skeletonRegion"> => ({ loading: LINKED_ACCOUNTS_LABELS.loading }), []);

	const identities = identitiesQuery.data?.data.identities ?? [];
	if (providers.length === 0 && identities.length === 0 && !identitiesQuery.isPending) {
		return null;
	}
	return (
		<section className="space-y-4 rounded-xl border bg-card p-6 lg:col-span-2" aria-labelledby="linked-accounts-heading">
			<div>
				<h2 id="linked-accounts-heading" className="text-lg font-semibold">
					{LINKED_ACCOUNTS_LABELS.title}
				</h2>
				<p className="text-sm text-muted-foreground">{LINKED_ACCOUNTS_LABELS.description}</p>
			</div>
			{identitiesQuery.isPending ? (
				<SkeletonRegion labels={loadingLabels}>
					<Skeleton className="h-20 w-full" />
				</SkeletonRegion>
			) : identitiesQuery.isError ? (
				<p role="alert" className="text-sm text-destructive">
					{resolveAuthErrorMessage(identitiesQuery.error)}
				</p>
			) : identities.length === 0 ? (
				<p className="text-sm text-muted-foreground">{LINKED_ACCOUNTS_LABELS.empty}</p>
			) : (
				<ul className="space-y-3" aria-label={LINKED_ACCOUNTS_LABELS.listLabel}>
					{identities.map((identity: LinkedSocialIdentity): JSX.Element => (
						<LinkedAccountRow key={identity.id} identity={identity} onUnlink={askToUnlink} />
					))}
				</ul>
			)}
			{providers.length === 0 ? null : (
				<div className="space-y-3 border-t pt-4">
					<div>
						<h3 className="text-sm font-semibold">{LINKED_ACCOUNTS_LABELS.linkTitle}</h3>
						<p className="text-sm text-muted-foreground">{LINKED_ACCOUNTS_LABELS.linkDescription}</p>
					</div>
					{linkError === null ? null : (
						<p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
							{linkError}
						</p>
					)}
					<SocialSignInButtons providers={providers} pendingProvider={pendingProvider} disabled={false} onSelect={startLink} />
				</div>
			)}
			<AlertDialog open={toUnlink !== null} onOpenChange={closeUnlinkDialog}>
				<AlertDialogContent
					severity="critical"
					align="start"
					actionOrder="cancel-first"
					labels={unlinkDialogLabels}
					confirmLoading={unlinkMutation.isPending}
					{...(confirmUnlink === undefined ? {} : { onConfirm: confirmUnlink })}>
					<AlertDialogMedia severity="critical">
						<Link2Off aria-hidden="true" />
					</AlertDialogMedia>
					<AlertDialogTitle>{toUnlink === null ? LINKED_ACCOUNTS_LABELS.unlink : LINKED_ACCOUNTS_LABELS.unlinkTitle(toUnlink.provider)}</AlertDialogTitle>
					<AlertDialogDescription>{LINKED_ACCOUNTS_LABELS.unlinkDescription}</AlertDialogDescription>
					{unlinkMutation.error === null ? null : (
						<p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
							{resolveAuthErrorMessage(unlinkMutation.error)}
						</p>
					)}
				</AlertDialogContent>
			</AlertDialog>
		</section>
	);
}
