"use client";

import { IntegrationGuide, type IntegrationGuideStep } from "@/contexts/pos/components/integration-guide";
import { PAIR_TERMINAL_SNIPPET_TITLE, PairTerminalSnippet } from "@/contexts/pos/components/terminals/pair-terminal-snippet";
import { POS_PAIRING_CODE_TTL_MS } from "@workspace/shared";
import { CheckCircle2, KeyRound, Plus } from "lucide-react";
import * as React from "react";

const MS_PER_MINUTE = 60_000;
const PAIRING_CODE_TTL_MINUTES = POS_PAIRING_CODE_TTL_MS / MS_PER_MINUTE;

const STEPS: readonly IntegrationGuideStep[] = [
	{
		id: "add",
		icon: <Plus className="size-4" aria-hidden="true" />,
		title: "Add the terminal here",
		body: `Name the till and pick its store. You get a one-time code, valid for ${String(PAIRING_CODE_TTL_MINUTES)} minutes.`,
	},
	{
		id: "enter",
		icon: <KeyRound className="size-4" aria-hidden="true" />,
		title: "Enter the code on the till",
		body: (
			<>
				The till sends it once to <code className="rounded bg-muted px-1 py-0.5 text-xs">{PAIR_TERMINAL_SNIPPET_TITLE}</code> — no key needed for this call.
			</>
		),
	},
	{
		id: "ready",
		icon: <CheckCircle2 className="size-4" aria-hidden="true" />,
		title: "The till is ready",
		body: (
			<>
				It receives its own API key, bound to this terminal. From then on it sends just <code className="rounded bg-muted px-1 py-0.5 text-xs">X-API-Key</code> to validate and
				check out redemptions.
			</>
		),
	},
];

export interface TerminalPairingGuideProps {
	/** The API's public origin (e.g. `https://api.example.com`). */
	readonly apiBaseUrl: string;
}

/**
 * "How pairing works": three steps beside the till's one pairing request. Presentational.
 *
 * **Design:** a configuration of the shared {@link IntegrationGuide} layout (F-07 — composition, no copied markup).
 */
export function TerminalPairingGuide({ apiBaseUrl }: TerminalPairingGuideProps): React.JSX.Element {
	return (
		<IntegrationGuide
			headingId="terminal-guide-heading"
			title="How pairing works"
			description="No keys to copy onto devices: each till exchanges a short-lived code for its own key."
			steps={STEPS}
			aside={
				<div className="min-w-0 space-y-2">
					<p className="text-sm font-medium text-foreground">The till&apos;s pairing request</p>
					<PairTerminalSnippet apiBaseUrl={apiBaseUrl} />
				</div>
			}
		/>
	);
}
