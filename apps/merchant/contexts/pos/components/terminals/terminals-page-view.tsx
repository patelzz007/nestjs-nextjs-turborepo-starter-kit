"use client";

import { FLEET_STAT_CARDS, MerchantTerminalsPageSkeleton } from "@/components/loading/merchant-page-skeletons";
import { MerchantStatCardsSkeleton } from "@/components/loading/merchant-skeleton-parts";
import { MerchantAccessDenied, MerchantCapabilityGate, prefetchForLocation, type LocationScopedPrefetch } from "@/contexts/tenancy";
import { MerchantLocationScopeBanner } from "@/components/layout/merchant-location-scope-banner";
import { MerchantPageHeader } from "@/components/merchant-ui/page-header";
import { StatCard } from "@workspace/ui/components/stat-card";
import { SkeletonRegion } from "@workspace/ui/components/skeleton-region";
import { AddTerminalDialog, type TerminalStoreOption } from "@/contexts/pos/components/terminals/add-terminal-dialog";
import { PairingCodeDialog } from "@/contexts/pos/components/terminals/pairing-code-dialog";
import { TerminalList } from "@/contexts/pos/components/terminals/terminal-list";
import { TerminalPairingGuide } from "@/contexts/pos/components/terminals/terminal-pairing-guide";
import { TerminalSettingsCard } from "@/contexts/pos/components/terminals/terminal-settings-card";
import { clientEnv } from "@/lib/env/env.client";
import { useActiveLocationFilter, useMerchantLocation } from "@/features/tenant-context/facade";
import { toFormSubmissionError } from "@/lib/forms/api-field-errors";
import { CREATE_TERMINAL_FIELD_ERRORS } from "@/contexts/pos/lib/terminals/create-terminal-form";
import {
	isPairingComplete,
	requiresRepairConfirmation,
	shouldKeepPollingPairing,
	summarizeTerminalPage,
	type TerminalStatsState,
} from "@/contexts/pos/lib/terminals/terminal-summary";
import { useQueryClient } from "@tanstack/react-query";
import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { initialDataOption, readPaginatedTotal } from "@workspace/client/lib/api/envelope";
import { useAbility } from "@workspace/client/lib/contexts/authorization";
import { useAuth } from "@workspace/client/lib/contexts/identity";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import {
	MERCHANT_CAPABILITY,
	MERCHANT_TERMINALS_PAGE_SIZE,
	nowEpochMs,
	type Envelope,
	type MerchantCreateTerminalInput,
	type MerchantTerminalPairing,
	type MerchantTerminalSettings,
	type MerchantTerminalSummary,
} from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import { Button } from "@workspace/ui/components/button";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogMedia, AlertDialogTitle } from "@workspace/ui/components/alert-dialog";
import type { UiKitLabelsOverride } from "@workspace/ui/lib/labels/ui-kit-labels";
import { CheckCircle2, Hourglass, Plus, RefreshCw, Store, Trash2 } from "lucide-react";
import * as React from "react";

/** How often the open pairing dialog asks whether the till has used its code. */
export const PAIRING_STATUS_POLL_INTERVAL_MS = 3000;

const CREATE_TERMINAL_FAILED_MESSAGE = "The terminal could not be added. Try again.";
const REMOVE_DIALOG_LABELS: UiKitLabelsOverride<"alertDialog"> = { confirm: "Remove terminal", loading: "Removing…" };
const REPAIR_DIALOG_LABELS: UiKitLabelsOverride<"alertDialog"> = { confirm: "Issue new code", loading: "Issuing…" };

/** Shown instead of a number that could not be loaded or cannot be counted from one page. */
const UNKNOWN_STAT_VALUE = "—";

/** What the stat row announces while the first page of tills loads. */
export const TERMINAL_STATS_LOADING_LABELS: UiKitLabelsOverride<"skeletonRegion"> = { loading: "Loading terminal totals…" };
const UNCOUNTABLE_STAT_HINT = "Too many terminals to count here — see the list";

function statValue(state: TerminalStatsState | undefined, key: "active" | "awaitingPairing" | "storesCovered"): string {
	return state?.kind === "exact" ? String(state.stats[key]) : UNKNOWN_STAT_VALUE;
}

function statHint(state: TerminalStatsState | undefined, hint: string): string {
	return state?.kind === "unavailable" ? UNCOUNTABLE_STAT_HINT : hint;
}

export interface TerminalsPageViewProps {
	readonly tenantSlug: string;
	/** Server-prefetched first page — the API's own envelope (real pagination meta) — with the store filter it was fetched for. */
	readonly initialTerminals?: LocationScopedPrefetch<Envelope<MerchantTerminalSummary[]>> | undefined;
	readonly initialSettings?: Envelope<MerchantTerminalSettings> | undefined;
}

/**
 * POS terminals route — listing needs `merchant:view_terminals` (terminal.read); adding a till and issuing its pairing
 * code `merchant:manage_terminals` (terminal.create); removing one `merchant:remove_terminals` (terminal.delete); the
 * "registered terminals only" policy is read with `merchant:view_api_keys` and changed with `merchant:manage_api_keys`.
 */
export function TerminalsPageView(props: TerminalsPageViewProps): React.JSX.Element {
	return (
		<MerchantCapabilityGate
			capability={MERCHANT_CAPABILITY.viewTerminals}
			loading={<MerchantTerminalsPageSkeleton />}
			fallback={
				<div className="space-y-8">
					<MerchantPageHeader title="POS terminals" description="Tills that validate redemptions." />
					<MerchantAccessDenied title="Terminal access required" description="Your role can't see the store's tills. Contact your account owner if a till needs pairing." />
				</div>
			}>
			<TerminalsPageContent {...props} />
		</MerchantCapabilityGate>
	);
}

function TerminalsPageContent({ tenantSlug, initialTerminals, initialSettings }: TerminalsPageViewProps): React.JSX.Element {
	const { api } = useAuth();
	const queryClient = useQueryClient();
	const ability = useAbility();
	const canRegister = ability.can("CREATE", "TERMINAL");
	const canRemove = ability.can("DELETE", "TERMINAL");
	const canViewPolicy = ability.can("READ", "API_KEY");
	const canChangePolicy = ability.can("CREATE", "API_KEY");
	const { locationId } = useActiveLocationFilter();
	const { activeLocation, accessibleLocations } = useMerchantLocation();

	const [isAddOpen, setIsAddOpen] = React.useState<boolean>(false);
	const [pairing, setPairing] = React.useState<MerchantTerminalPairing | null>(null);
	const [pairingTerminalId, setPairingTerminalId] = React.useState<string | null>(null);
	const [terminalToRepair, setTerminalToRepair] = React.useState<MerchantTerminalSummary | null>(null);
	const [terminalToRemove, setTerminalToRemove] = React.useState<MerchantTerminalSummary | null>(null);
	const [removingTerminalId, setRemovingTerminalId] = React.useState<string | null>(null);

	// Seed only with terminals the server fetched for this exact filter — never another store's under this key.
	const prefetchedTerminals = prefetchForLocation(initialTerminals, locationId);

	const terminalsQuery = api.tenants.terminals.list.useQuery({ tenantSlug, page: 1, limit: MERCHANT_TERMINALS_PAGE_SIZE, locationId }, initialDataOption(prefetchedTerminals));
	const terminals: readonly MerchantTerminalSummary[] = terminalsQuery.data?.data ?? [];
	const totalTerminals: number = readPaginatedTotal(terminalsQuery.data?.meta, terminals.length);
	const statsState: TerminalStatsState | undefined = terminalsQuery.data === undefined ? undefined : summarizeTerminalPage(terminals, totalTerminals);

	// While a code is on screen, watch the terminal's own store — and stop as soon as the till paired, the code
	// expired, or the terminal cannot be observed on the page (there is no per-terminal status endpoint).
	const pairingStatusQuery = api.tenants.terminals.list.useQuery(
		{ tenantSlug, page: 1, limit: MERCHANT_TERMINALS_PAGE_SIZE, locationId: pairing?.terminal.locationId },
		{
			enabled: pairing !== null,
			refetchInterval: (query): number | false =>
				pairing !== null && shouldKeepPollingPairing(pairing, { terminals: query.state.data?.data }, nowEpochMs()) ? PAIRING_STATUS_POLL_INTERVAL_MS : false,
		},
	);
	const polledTerminal = pairing === null ? undefined : pairingStatusQuery.data?.data.find((terminal) => terminal.id === pairing.terminal.id);
	const isPaired = pairing !== null && isPairingComplete(pairing.terminal, polledTerminal);

	const settingsQuery = api.tenants.terminals.settings.useQuery({ tenantSlug }, { ...initialDataOption(initialSettings), enabled: canViewPolicy });

	/** Every terminal list of this tenant (any store, the pairing poll included) is stale after a change. */
	const invalidateTerminals = React.useCallback((): void => {
		void queryClient.invalidateQueries({ queryKey: apiRouter.tenants.terminals.list.scopeKey({ tenantSlug }) });
	}, [tenantSlug, queryClient]);

	const createMutation = api.tenants.terminals.create.useMutation({
		onSuccess: (response): void => {
			setIsAddOpen(false);
			setPairing(response.data);
			invalidateTerminals();
		},
	});

	const pairingCodeMutation = api.tenants.terminals.pairingCode.useMutation({
		onSuccess: (response): void => {
			setPairing(response.data);
			invalidateTerminals();
		},
		onError: (error): void => {
			toastMessage.error({ title: resolveAuthErrorMessage(error) });
		},
		onSettled: (): void => {
			setPairingTerminalId(null);
		},
	});

	const removeMutation = api.tenants.terminals.remove.useMutation();

	const updateSettingsMutation = api.tenants.terminals.updateSettings.useMutation({
		onSuccess: (): void => {
			void settingsQuery.refetch();
		},
	});

	const stores = React.useMemo(
		(): readonly TerminalStoreOption[] => accessibleLocations.map((location): TerminalStoreOption => ({ id: location.id, name: location.name })),
		[accessibleLocations],
	);
	// The store in view. A member with a single store always has it in view ("All locations" needs two), so
	// only a member looking at all of several stores picks one in the dialog.
	const defaultStoreId: string | undefined = activeLocation?.id;

	const resetCreate = createMutation.reset;
	const handleAddOpenChange = React.useCallback(
		(open: boolean): void => {
			if (open) {
				resetCreate();
			}
			setIsAddOpen(open);
		},
		[resetCreate],
	);

	const handleOpenAdd = React.useCallback((): void => {
		handleAddOpenChange(true);
	}, [handleAddOpenChange]);

	const handleCreate = React.useCallback(
		(input: MerchantCreateTerminalInput): void => {
			createMutation.mutate({ tenantSlug, ...input });
		},
		[createMutation, tenantSlug],
	);

	const issuePairingCode = React.useCallback(
		(terminal: MerchantTerminalSummary): void => {
			setPairingTerminalId(terminal.id);
			pairingCodeMutation.mutate({ tenantSlug, id: terminal.id });
		},
		[tenantSlug, pairingCodeMutation],
	);

	const handlePairRequest = React.useCallback(
		(terminal: MerchantTerminalSummary): void => {
			if (requiresRepairConfirmation(terminal.status)) {
				setTerminalToRepair(terminal);
				return;
			}
			issuePairingCode(terminal);
		},
		[issuePairingCode],
	);

	// These dialogs have no trigger of their own (the page opens them by setting what they show), so they
	// only ever report closing — and their confirm exists only while there is something to confirm.
	const handleRepairDialogChange = React.useCallback((): void => {
		setTerminalToRepair(null);
	}, []);

	const handleConfirmRepair = React.useMemo(
		(): (() => void) | undefined =>
			terminalToRepair === null
				? undefined
				: (): void => {
						setTerminalToRepair(null);
						issuePairingCode(terminalToRepair);
					},
		[issuePairingCode, terminalToRepair],
	);

	const handlePairingDialogChange = React.useCallback((): void => {
		setPairing(null);
		// The till may have paired while the dialog was open: the list shows its new state.
		invalidateTerminals();
	}, [invalidateTerminals]);

	const handleRemoveDialogChange = React.useCallback((): void => {
		if (removingTerminalId === null) {
			setTerminalToRemove(null);
		}
	}, [removingTerminalId]);

	const handleConfirmRemove = React.useMemo((): (() => void) | undefined => {
		if (terminalToRemove === null) {
			return undefined;
		}
		const removed = terminalToRemove;
		return (): void => {
			setRemovingTerminalId(removed.id);
			removeMutation.mutate(
				{ tenantSlug, id: removed.id },
				{
					onSuccess: (): void => {
						setTerminalToRemove(null);
						toastMessage.success({ title: `“${removed.name}” removed`, description: "Its key no longer works." });
						invalidateTerminals();
					},
					// Keep the dialog open so the merchant can retry.
					onError: (error): void => {
						toastMessage.error({ title: resolveAuthErrorMessage(error) });
					},
					onSettled: (): void => {
						setRemovingTerminalId(null);
					},
				},
			);
		};
	}, [invalidateTerminals, tenantSlug, removeMutation, terminalToRemove]);

	const refetchTerminals = terminalsQuery.refetch;
	const handleRetryTerminals = React.useCallback((): void => {
		void refetchTerminals();
	}, [refetchTerminals]);

	const handleRetrySettings = React.useCallback((): void => {
		void settingsQuery.refetch();
	}, [settingsQuery]);

	const handleRequireRegisteredTerminalsChange = React.useCallback(
		(requireRegisteredTerminals: boolean): void => {
			updateSettingsMutation.mutate({ tenantSlug, requireRegisteredTerminals });
		},
		[tenantSlug, updateSettingsMutation],
	);

	const truncationNote = totalTerminals > terminals.length ? `Showing the newest ${String(terminals.length)} of ${String(totalTerminals)} terminals.` : null;

	return (
		<div className="space-y-8">
			<MerchantPageHeader
				title="POS terminals"
				description="Register each till once with a one-time pairing code. Paired tills get their own key, so you can switch one off without touching the rest."
				actions={
					canRegister ? (
						<Button onClick={handleOpenAdd}>
							<Plus className="size-4" aria-hidden="true" />
							Add terminal
						</Button>
					) : null
				}
			/>
			<MerchantLocationScopeBanner filteredNote="Only this store's tills are listed and counted." allStoresNote="Listing the tills of every store you can access." />

			{terminalsQuery.isPending ? (
				<SkeletonRegion labels={TERMINAL_STATS_LOADING_LABELS}>
					<MerchantStatCardsSkeleton count={FLEET_STAT_CARDS} className="sm:grid-cols-3" />
				</SkeletonRegion>
			) : (
				<div className="grid gap-4 sm:grid-cols-3">
					<StatCard
						label="Active"
						tone="green"
						value={statValue(statsState, "active")}
						hint={statHint(statsState, "Paired and ready to redeem")}
						icon={<CheckCircle2 className="size-5" aria-hidden="true" />}
					/>
					<StatCard
						label="Awaiting pairing"
						tone="yellow"
						value={statValue(statsState, "awaitingPairing")}
						hint={statHint(statsState, "Code issued, till not paired yet")}
						icon={<Hourglass className="size-5" aria-hidden="true" />}
					/>
					<StatCard
						label="Stores covered"
						tone="blue"
						value={statValue(statsState, "storesCovered")}
						hint={statHint(statsState, "With at least one active till")}
						icon={<Store className="size-5" aria-hidden="true" />}
					/>
				</div>
			)}

			<TerminalList
				terminals={terminals}
				isLoading={terminalsQuery.isPending}
				isError={terminalsQuery.isError}
				onRetry={handleRetryTerminals}
				onAddRequest={canRegister ? handleOpenAdd : null}
				pairingTerminalId={pairingTerminalId}
				removingTerminalId={removingTerminalId}
				onPairRequest={canRegister ? handlePairRequest : null}
				onRemoveRequest={canRemove ? setTerminalToRemove : null}
				truncationNote={truncationNote}
			/>

			{canViewPolicy ? (
				<TerminalSettingsCard
					settings={settingsQuery.data?.data}
					isLoading={settingsQuery.isPending}
					isError={settingsQuery.isError}
					onRetry={handleRetrySettings}
					isSaving={updateSettingsMutation.isPending}
					saveErrorMessage={updateSettingsMutation.error === null ? null : resolveAuthErrorMessage(updateSettingsMutation.error)}
					onRequireRegisteredTerminalsChange={canChangePolicy ? handleRequireRegisteredTerminalsChange : null}
				/>
			) : null}

			<TerminalPairingGuide apiBaseUrl={clientEnv.NEXT_PUBLIC_API_URL} />

			<AddTerminalDialog
				open={isAddOpen}
				onOpenChange={handleAddOpenChange}
				stores={stores}
				defaultStoreId={defaultStoreId}
				isPending={createMutation.isPending}
				submissionError={createMutation.error === null ? null : toFormSubmissionError(createMutation.error, CREATE_TERMINAL_FIELD_ERRORS, CREATE_TERMINAL_FAILED_MESSAGE)}
				onSubmit={handleCreate}
			/>

			<PairingCodeDialog
				pairing={pairing}
				onOpenChange={handlePairingDialogChange}
				isPaired={isPaired}
				apiBaseUrl={clientEnv.NEXT_PUBLIC_API_URL}
				onNewCode={issuePairingCode}
				isIssuingCode={pairingCodeMutation.isPending}
			/>

			<AlertDialog open={terminalToRepair !== null} onOpenChange={handleRepairDialogChange}>
				<AlertDialogContent
					severity="warning"
					align="start"
					actionOrder="cancel-first"
					labels={REPAIR_DIALOG_LABELS}
					{...(handleConfirmRepair === undefined ? {} : { onConfirm: handleConfirmRepair })}>
					<AlertDialogMedia severity="warning">
						<RefreshCw aria-hidden="true" />
					</AlertDialogMedia>
					<AlertDialogTitle>Re-pair “{terminalToRepair?.name ?? ""}”?</AlertDialogTitle>
					<AlertDialogDescription>
						A new one-time code is issued now. As soon as a till uses it, this till&apos;s current key stops working — until then it keeps running.
					</AlertDialogDescription>
				</AlertDialogContent>
			</AlertDialog>

			<AlertDialog open={terminalToRemove !== null} onOpenChange={handleRemoveDialogChange}>
				<AlertDialogContent
					severity="critical"
					align="start"
					actionOrder="cancel-first"
					labels={REMOVE_DIALOG_LABELS}
					confirmLoading={removingTerminalId !== null}
					{...(handleConfirmRemove === undefined ? {} : { onConfirm: handleConfirmRemove })}>
					<AlertDialogMedia severity="critical">
						<Trash2 aria-hidden="true" />
					</AlertDialogMedia>
					<AlertDialogTitle>Remove “{terminalToRemove?.name ?? ""}”?</AlertDialogTitle>
					<AlertDialogDescription>
						The till stops working immediately and its key is revoked. This can&apos;t be undone — add it again and pair it to reconnect.
					</AlertDialogDescription>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
