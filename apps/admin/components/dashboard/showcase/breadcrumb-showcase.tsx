"use client";

import { Button } from "@workspace/ui/components/button";
import type { BreadcrumbItem } from "@workspace/ui/components/breadcrumb-context";
import { BreadcrumbTrail } from "@workspace/ui/components/breadcrumb-trail";
import { Activity, FileText, Home, LayoutDashboard, Settings, Shield, SlidersHorizontal, Users } from "lucide-react";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { useCallback, useState } from "react";

import { ROUTES } from "@/lib/routes";

// ── Demo data — content lives at the smart level (rules 9/10); the dumb
// trail only renders what it is given. Icons are mandatory on every crumb. ──

const demoTrailDefault: readonly BreadcrumbItem[] = [
	{ label: "Home", href: "/", icon: Home },
	{ label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
	{ label: "Analytics", icon: Activity },
];

const demoTrailLong: readonly BreadcrumbItem[] = [
	{ label: "Home", href: "/", icon: Home },
	{ label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
	{ label: "Analytics", href: "/analytics", icon: Activity },
	{ label: "Reports", href: "/analytics/reports", icon: FileText },
	{ label: "Marketing", href: "/analytics/reports/marketing", icon: Users },
	{ label: "Campaigns", icon: SlidersHorizontal },
];

const demoTrailSettings: readonly BreadcrumbItem[] = [
	{ label: "Account", href: ROUTES.account.index, icon: Settings },
	{ label: "Security", href: ROUTES.account.security, icon: Shield },
	{ label: "Sessions", icon: Users },
];

type DemoStatus = "loading" | "error" | "ready";

/** The state toggle's buttons, in order. */
const DEMO_STATUSES: readonly { readonly value: DemoStatus; readonly label: string }[] = [
	{ value: "ready", label: "Ready" },
	{ value: "loading", label: "Loading" },
	{ value: "error", label: "Error" },
];

interface DemoStatusButtonProps {
	readonly status: DemoStatus;
	readonly label: string;
	readonly isActive: boolean;
	readonly onSelect: (status: DemoStatus) => void;
}

/** One state of the demo trail: it switches the trail to the state it stands for. */
function DemoStatusButton({ status, label, isActive, onSelect }: DemoStatusButtonProps): React.JSX.Element {
	const handleClick = useCallback((): void => {
		onSelect(status);
	}, [onSelect, status]);
	return (
		<Button size="sm" variant={isActive ? "default" : "outline"} aria-pressed={isActive} onClick={handleClick}>
			{label}
		</Button>
	);
}

interface DemoRowProps {
	readonly label: string;
	readonly children: React.ReactNode;
}

/** Labeled demo row. Callers neutralize the trail's baked-in `mb-6` with `-mb-6`. */
function DemoRow({ label, children }: DemoRowProps): React.JSX.Element {
	return (
		<div className="flex flex-col gap-2">
			<span className="text-xs font-medium text-muted-foreground">{label}</span>
			{children}
		</div>
	);
}

/** Smart breadcrumb demo — wires fake data + the state machine; the trail stays dumb. */
export function BreadcrumbShowcase(): React.JSX.Element {
	const [status, setStatus] = useState<DemoStatus>("ready");

	// Demo crumbs link nowhere — swallow navigation so the demo never leaves
	// the page (real apps pass Next.js `Link` instead).
	const preventDemoNavigation = useCallback((event: React.MouseEvent<HTMLAnchorElement>): void => {
		event.preventDefault();
	}, []);

	const renderDemoLink = useCallback(
		(item: BreadcrumbItem): React.ReactElement => {
			// The trail replaces the children with the crumb label (cloneElement), so the label here is never duplicated.
			return (
				<a href={item.href} onClick={preventDemoNavigation}>
					{item.label}
				</a>
			);
		},
		[preventDemoNavigation],
	);

	// Copy feedback goes through the app-global Toast & Toastr manager
	// (same wiring as the dashboard layout's copy action).
	const handleCopy = useCallback((ok: boolean): void => {
		if (ok) {
			toastMessage.success({ title: "Link copied", description: "The page URL is on your clipboard." });
		} else {
			toastMessage.error({ title: "Could not copy link", description: "Copy the URL from the address bar instead." });
		}
	}, []);

	const handleRetry = useCallback((): void => {
		setStatus("ready");
	}, []);

	return (
		<section aria-labelledby="breadcrumb-gallery-title" className="rounded-lg border bg-card p-4 text-card-foreground shadow-xs sm:p-6">
			<h2 id="breadcrumb-gallery-title" className="text-sm font-medium">
				Breadcrumbs
			</h2>
			<p className="mt-1 text-xs text-muted-foreground">
				Context-driven trails with mandatory icons — collapse with a hidden-crumbs popover, compact/scrollable variants, custom separators, copy-link, and loading/error
				states.
			</p>

			<div className="mt-5 space-y-6 border-t pt-4">
				<DemoRow label="Default trail">
					{/* `-mb-6` cancels the trail's baked-in bottom margin so the card's
					    own spacing (space-y-6) controls the rhythm. */}
					<div className="-mb-6">
						<BreadcrumbTrail items={demoTrailDefault} status="ready" renderLink={renderDemoLink} onCopy={handleCopy} />
					</div>
				</DemoRow>

				<DemoRow label="Collapsed — first + last 3, the middle hides in a popover">
					<div className="-mb-6">
						<BreadcrumbTrail items={demoTrailLong} status="ready" maxItems={4} renderLink={renderDemoLink} />
					</div>
				</DemoRow>

				<DemoRow label="Compact + scrollable (single line for dense page chrome)">
					<div className="-mb-6">
						<BreadcrumbTrail items={demoTrailLong} status="ready" size="sm" scrollable renderLink={renderDemoLink} />
					</div>
				</DemoRow>

				<DemoRow label="Custom separator (›)">
					<div className="-mb-6">
						<BreadcrumbTrail items={demoTrailSettings} status="ready" separator={<span>›</span>} renderLink={renderDemoLink} />
					</div>
				</DemoRow>

				<DemoRow label={`State — ${status}`}>
					<div className="flex flex-wrap items-center gap-3">
						<div className="-mb-6 min-w-0 flex-1">
							<BreadcrumbTrail
								items={status === "ready" ? demoTrailSettings : []}
								status={status}
								errorMessage="Could not resolve the session trail"
								onRetry={handleRetry}
								renderLink={renderDemoLink}
							/>
						</div>
						<div className="flex shrink-0 flex-wrap gap-2">
							{DEMO_STATUSES.map(({ value, label }) => (
								<DemoStatusButton key={value} status={value} label={label} isActive={status === value} onSelect={setStatus} />
							))}
						</div>
					</div>
				</DemoRow>
			</div>
		</section>
	);
}
