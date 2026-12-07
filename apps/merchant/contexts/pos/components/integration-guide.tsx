import * as React from "react";

// One layout for the merchant console's integration guides (plan item F-07): the API-key guide and the terminal
// pairing guide were the same card twice — a header, numbered steps beside example requests, optional tips.
//
// Design (OOP / SOLID): a presentational component configured by data (OCP — a new guide is new props, not a new
// layout); SRP — layout only, each guide keeps its own steps and snippets; composition over inheritance (the
// example-request panel is passed in as `aside`).

/** One numbered step of a guide. */
export interface IntegrationGuideStep {
	readonly id: string;
	readonly icon: React.ReactNode;
	readonly title: string;
	readonly body: React.ReactNode;
}

/** One tip in a guide's footer strip. */
export interface IntegrationGuideTip {
	readonly icon: React.ReactNode;
	readonly text: string;
}

export interface IntegrationGuideProps {
	/** The heading's id, named by the section's `aria-labelledby` (unique on the page). */
	readonly headingId: string;
	readonly title: string;
	readonly description: React.ReactNode;
	readonly steps: readonly IntegrationGuideStep[];
	/** The example-request panel shown beside the steps. */
	readonly aside: React.ReactNode;
	/** Optional tips under the card; none renders no strip. */
	readonly tips?: readonly IntegrationGuideTip[];
}

/**
 * A guide card: header, numbered steps beside `aside`, and an optional tips strip.
 *
 * **How to use:** `<IntegrationGuide headingId="x-heading" title="…" description="…" steps={STEPS} aside={<Snippets />} />`.
 * **Where to use:** the merchant console's POS pages (API keys, terminals) — any "how to connect" card.
 * **Design:** presentational and data-driven (OCP); the caller owns copy and snippets (SRP).
 */
export function IntegrationGuide({ headingId, title, description, steps, aside, tips = [] }: IntegrationGuideProps): React.JSX.Element {
	return (
		<section aria-labelledby={headingId} className="rounded-xl border border-border bg-card shadow-xs">
			<div className="border-b border-border px-5 py-4 sm:px-6">
				<h2 id={headingId} className="text-base font-semibold text-foreground">
					{title}
				</h2>
				<p className="mt-1 text-sm text-muted-foreground">{description}</p>
			</div>

			<div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-8">
				<ol className="space-y-5">
					{steps.map((step, index): React.JSX.Element => (
						<li key={step.id} className="flex gap-4">
							<span
								aria-hidden="true"
								className="flex size-8 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-sm font-semibold text-primary tabular-nums">
								{index + 1}
							</span>
							<div className="min-w-0 space-y-1 pt-1">
								<p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
									<span className="text-primary">{step.icon}</span>
									{step.title}
								</p>
								<p className="text-sm text-muted-foreground">{step.body}</p>
							</div>
						</li>
					))}
				</ol>

				{aside}
			</div>

			{tips.length > 0 ? (
				<ul className="grid gap-3 border-t border-border bg-muted/30 px-5 py-4 sm:grid-cols-3 sm:px-6">
					{tips.map((tip): React.JSX.Element => (
						<li key={tip.text} className="flex gap-2.5 text-xs text-muted-foreground">
							<span className="mt-0.5 text-primary">{tip.icon}</span>
							{tip.text}
						</li>
					))}
				</ul>
			) : null}
		</section>
	);
}
