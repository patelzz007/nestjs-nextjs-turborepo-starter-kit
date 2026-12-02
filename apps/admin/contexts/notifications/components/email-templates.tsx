"use client";

import { keepPreviousData } from "@tanstack/react-query";
import { useAuth } from "@workspace/client/lib/contexts/identity";
import { useAbility } from "@workspace/client/lib/contexts/authorization";

import { DisabledActionButton } from "@/components/common/disabled-action-button";
import { EmailPreviewBodySkeleton, EmailTemplateMetaSkeleton, EmailTemplatesPageSkeleton } from "@/components/loading/email-skeletons";
import { EMAIL_PREVIEW_LOADING_LABELS, EMAIL_TEMPLATE_DETAILS_LOADING_LABELS } from "@/components/loading/loading-labels";
import { initialDataOption } from "@workspace/client/lib/api/envelope";
import type { EmailPreview, EmailPreviewListResponse, EmailTemplateKey, EmailTemplateMeta, Envelope } from "@workspace/shared";
import { useUrlState } from "@workspace/client/lib/url-state/use-url-state";
import { EMAIL_TEMPLATES_URL_STATE } from "@/lib/url-state/selection";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { SkeletonRegion } from "@workspace/ui/components/skeleton-region";
import { toastMessage } from "@workspace/ui/components/toast";
import { cn } from "@workspace/ui/lib/core/utils";
import { Check, Copy, FileCode2, Loader2, Mail, Send } from "lucide-react";
import * as React from "react";

import { selectedEmailTemplateKey } from "../lib/email-template-selection";

/** How long the "Copied" state stays on the copy button. */
const COPIED_INDICATOR_MS = 1600;

/** Active preview mode — HTML iframe or raw source. */
type PreviewMode = "preview" | "html" | "text";

const MODE_TABS: readonly { readonly key: PreviewMode; readonly label: string }[] = [
	{ key: "preview", label: "Preview" },
	{ key: "html", label: "HTML" },
	{ key: "text", label: "Text" },
];

/** One template row in the index — dumb component, fully controlled via props. */
function TemplateIndexRow({
	template,
	active,
	onSelect,
	onIntent,
}: {
	readonly template: EmailTemplateMeta;
	readonly active: boolean;
	readonly onSelect: (key: EmailTemplateKey) => void;
	/** The pointer or keyboard focus reached the row — warm its preview before the click. */
	readonly onIntent: (key: EmailTemplateKey) => void;
}): React.JSX.Element {
	const handleSelect = React.useCallback((): void => {
		onSelect(template.key);
	}, [template.key, onSelect]);
	const handleIntent = React.useCallback((): void => {
		onIntent(template.key);
	}, [template.key, onIntent]);

	return (
		<Button
			type="button"
			variant="nav"
			onClick={handleSelect}
			onPointerEnter={handleIntent}
			onFocus={handleIntent}
			aria-current={active ? "true" : undefined}
			className={cn(
				"h-auto w-full flex-col items-start gap-0.5 rounded-md px-3 py-2.5 text-left whitespace-normal transition-colors",
				active ? "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground" : "hover:bg-accent hover:text-accent-foreground",
			)}>
			<span className={cn("text-sm font-medium", active ? "text-primary-foreground" : "text-foreground")}>{template.label}</span>
			<span className={cn("text-xs leading-snug font-normal", active ? "text-primary-foreground/80" : "text-muted-foreground")}>{template.description}</span>
		</Button>
	);
}

/** One mode tab — dumb component with a memoized handler. */
function ModeTabButton({
	tab,
	active,
	onSelect,
}: {
	readonly tab: (typeof MODE_TABS)[number];
	readonly active: boolean;
	readonly onSelect: (mode: PreviewMode) => void;
}): React.JSX.Element {
	const handleSelect = React.useCallback((): void => {
		onSelect(tab.key);
	}, [tab.key, onSelect]);

	return (
		<Button
			type="button"
			variant={active ? "default" : "ghost"}
			size="xs"
			onClick={handleSelect}
			className={cn("rounded px-2.5 py-1 text-xs font-medium", !active && "text-muted-foreground hover:text-foreground")}>
			{tab.label}
		</Button>
	);
}

/** Copies the shown template's HTML or text, and says "Copied" for a moment after. */
function CopyPreviewButton({ content }: { readonly content: string }): React.JSX.Element {
	const [copied, setCopied] = React.useState(false);
	const copiedTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	const handleCopy = React.useCallback((): void => {
		navigator.clipboard.writeText(content).then(
			(): void => {
				setCopied(true);
				toastMessage.success({ title: "Copied to clipboard" });
				if (copiedTimerRef.current !== null) clearTimeout(copiedTimerRef.current);
				copiedTimerRef.current = setTimeout((): void => {
					setCopied(false);
				}, COPIED_INDICATOR_MS);
			},
			(): void => {
				toastMessage.error({ title: "Could not copy", description: "The browser blocked clipboard access. Select the text and copy it manually." });
			},
		);
	}, [content]);
	React.useEffect((): (() => void) => {
		return (): void => {
			if (copiedTimerRef.current !== null) clearTimeout(copiedTimerRef.current);
		};
	}, []);
	return (
		<Button variant="outline" size="sm" onClick={handleCopy} className="gap-1.5">
			{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
			{copied ? "Copied" : "Copy"}
		</Button>
	);
}

interface SendTestButtonProps {
	readonly templateKey: EmailTemplateKey;
	readonly isSending: boolean;
	readonly onSend: (key: EmailTemplateKey) => void;
}

/** Sends the shown template's sample through the real sender. */
function SendTestButton({ templateKey, isSending, onSend }: SendTestButtonProps): React.JSX.Element {
	const handleSend = React.useCallback((): void => {
		onSend(templateKey);
	}, [onSend, templateKey]);
	return (
		<Button variant="default" size="sm" onClick={handleSend} disabled={isSending} className="gap-1.5">
			{isSending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
			{isSending ? "Sending…" : "Send test email"}
		</Button>
	);
}

/**
 * Email template preview — the smart component (rules 9–10).
 *
 * The page fetches the template list + the selected template's rendered
 * preview from the API (sample props only), then hands the raw HTML/text to
 * dumb presentational pieces. A "Send test email" button fires the selected
 * template's sample props through the real sender — in dev it lands in
 * `EMAIL_TEST_TO` (so it never spams the sample recipient).
 */
export default function EmailPreviewPage({
	initialList,
	initialDetail,
}: {
	readonly initialList: Envelope<EmailPreviewListResponse>;
	readonly initialDetail?: Envelope<EmailPreview> | undefined;
}): React.JSX.Element {
	const { api } = useAuth();
	const ability = useAbility();
	// `POST /notifications/email-preview/:key/send` requires CREATE on EMAIL (previewing needs only READ).
	const canSendTest = ability.can("CREATE", "EMAIL");

	// The selected template is `?key=` (lib/url-state/selection): the URL is the
	// only copy, so links, reloads and back/forward all show the same template.
	const [selection, updateSelection] = useUrlState(EMAIL_TEMPLATES_URL_STATE);
	const selectedKey = selection.key;

	const listQuery = api.email.previewList.useQuery(undefined, initialDataOption(initialList));

	// `templates` is memoized on the query result so its identity is stable
	// between renders (rule 16: avoid unnecessary re-renders).
	const templates = React.useMemo(() => listQuery.data?.data.templates ?? [], [listQuery.data]);

	// Effective key: an explicit selection wins; otherwise the first template (the same choice the server page
	// prefetched). Deriving (instead of an effect that calls setState) keeps the render pure and satisfies the
	// React Compiler's rules.
	const effectiveKey: string = selectedEmailTemplateKey(selectedKey, templates) ?? "";

	// The preview mode belongs to the template it was picked for: selecting
	// another template (by click or by back/forward) starts on "preview" again.
	const [modeChoice, setModeChoice] = React.useState<{ readonly key: string; readonly mode: PreviewMode }>({ key: effectiveKey, mode: "preview" });
	const mode: PreviewMode = modeChoice.key === effectiveKey ? modeChoice.mode : "preview";

	const detailInitialData = React.useMemo((): Envelope<EmailPreview> | undefined => {
		if (initialDetail === undefined || effectiveKey.length === 0) {
			return undefined;
		}
		if (initialDetail.data.key !== effectiveKey) {
			return undefined;
		}
		return initialDetail;
	}, [effectiveKey, initialDetail]);

	// Previews are rendered from fixed sample props, so a fetched one never goes stale. While the
	// next one loads, the current one stays on screen (`keepPreviousData`) — the preview never blanks
	// or remounts — and hovering or focusing a row usually has it cached before the click.
	const detailQuery = api.email.previewDetail.useQuery(
		{ key: effectiveKey },
		{
			enabled: effectiveKey.length > 0,
			...initialDataOption(detailInitialData),
			placeholderData: keepPreviousData,
			staleTime: Number.POSITIVE_INFINITY,
			refetchOnWindowFocus: false,
			refetchOnReconnect: false,
		},
	);
	const prefetchDetail = api.email.previewDetail.usePrefetch({ staleTime: Number.POSITIVE_INFINITY });
	const handleRowIntent = React.useCallback(
		(key: EmailTemplateKey): void => {
			prefetchDetail({ key });
		},
		[prefetchDetail],
	);

	// Send-test mutation — fires the selected template's sample props through
	// the real sender. In dev `EMAIL_TEST_TO` redirects it to the developer.
	const sendMutation = api.email.previewSend.useMutation();

	// What is on screen: the selected template's preview, or the previous one while it loads.
	const shownPreview: EmailPreview | undefined = detailQuery.data?.data;
	// The selected template's own preview — what Copy and Send act on.
	const preview: EmailPreview | undefined = shownPreview?.key === effectiveKey ? shownPreview : undefined;
	const isSwitching = effectiveKey.length > 0 && preview === undefined;
	// The header comes from the already-loaded list, so it switches at once with the selection.
	const selectedMeta: EmailTemplateMeta | undefined = templates.find((template) => template.key === effectiveKey);

	const handleSelectTemplate = React.useCallback(
		(key: EmailTemplateKey): void => {
			updateSelection({ key });
		},
		[updateSelection],
	);

	const handleSelectMode = React.useCallback(
		(nextMode: PreviewMode): void => {
			setModeChoice({ key: effectiveKey, mode: nextMode });
		},
		[effectiveKey],
	);

	const handleSendTest = React.useCallback(
		(key: EmailTemplateKey): void => {
			sendMutation
				.mutateAsync({ key })
				.then((data): void => {
					const result = data.data;
					if (result.ok) {
						toastMessage.success({ title: result.mode === "send" ? `Sent! Resend id ${result.id}` : `Queued (${result.mode}) — id ${result.id}` });
					} else {
						toastMessage.error({ title: `Send failed: ${result.reason}${result.detail !== undefined ? ` — ${result.detail}` : ""}` });
					}
				})
				.catch((): void => {
					toastMessage.error({ title: "Send request failed — check that the API is running." });
				});
		},
		[sendMutation],
	);

	if (listQuery.isLoading) {
		return <EmailTemplatesPageSkeleton />;
	}

	if (listQuery.error) {
		return (
			<div className="rounded-lg border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
				Failed to load email templates — check that the API is running and you&apos;re signed in.
			</div>
		);
	}

	return (
		<div className="mx-auto w-full space-y-6">
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<h1 className="text-2xl font-semibold tracking-tight text-foreground">Email Templates</h1>
					<p className="mt-1 max-w-xl text-sm text-muted-foreground">
						Every transactional email rendered with sample props — preview the exact HTML / plain-text output, or hit{" "}
						<span className="font-medium text-foreground">Send test email</span> to fire the sample data through the real pipeline (dev: redirected to{" "}
						<code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">EMAIL_TEST_TO</code>).
					</p>
				</div>
				<Badge variant="secondary" className="gap-1.5">
					<Mail className="size-3" />
					{String(templates.length)} templates
				</Badge>
			</header>

			<div className="grid gap-6 lg:grid-cols-[280px_1fr]">
				{/* ── Template index ─────────────────────────────────────── */}
				<Card className="h-fit">
					<CardHeader className="pb-3">
						<CardTitle className="text-base">Templates</CardTitle>
						<CardDescription>Pick one to inspect</CardDescription>
					</CardHeader>
					<CardContent className="space-y-1 p-2">
						{templates.map((template) => (
							<TemplateIndexRow key={template.key} template={template} active={template.key === effectiveKey} onSelect={handleSelectTemplate} onIntent={handleRowIntent} />
						))}
					</CardContent>
				</Card>

				{/* ── Preview pane ──────────────────────────────────────── */}
				<div className="space-y-4">
					{effectiveKey.length === 0 ? (
						<div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">Select a template to preview.</div>
					) : (
						<Card>
							<CardHeader className="flex flex-wrap items-center justify-between gap-3 space-y-0 pb-4">
								{selectedMeta !== undefined ? (
									<div className="min-w-0">
										<div className="flex items-center gap-2">
											<CardTitle className="text-lg">{selectedMeta.label}</CardTitle>
											<Badge variant="outline" className="font-mono text-[10px]">
												{selectedMeta.key}
											</Badge>
										</div>
										<CardDescription className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
											<span>To {selectedMeta.sampleTo}</span>
											<span>Subject: {selectedMeta.sampleSubject}</span>
										</CardDescription>
									</div>
								) : (
									<SkeletonRegion labels={EMAIL_TEMPLATE_DETAILS_LOADING_LABELS} className="min-w-0">
										<EmailTemplateMetaSkeleton />
									</SkeletonRegion>
								)}
								<div className="flex items-center gap-2">
									<div className="flex items-center gap-0.5 rounded-md border p-0.5">
										{MODE_TABS.map((tab) => (
											<ModeTabButton key={tab.key} tab={tab} active={mode === tab.key} onSelect={handleSelectMode} />
										))}
									</div>
									{preview === undefined ? (
										<Button variant="outline" size="sm" disabled className="gap-1.5">
											<Copy className="size-3.5" />
											Copy
										</Button>
									) : (
										<CopyPreviewButton key={preview.key} content={mode === "text" ? preview.text : preview.html} />
									)}
									{canSendTest && preview === undefined ? (
										<Button variant="default" size="sm" disabled className="gap-1.5">
											<Send className="size-3.5" />
											Send test email
										</Button>
									) : null}
									{canSendTest && preview !== undefined ? <SendTestButton templateKey={preview.key} isSending={sendMutation.isPending} onSend={handleSendTest} /> : null}
									{canSendTest ? null : (
										<DisabledActionButton size="sm" className="gap-1.5" reason="Sending test emails requires the email create permission.">
											<Send className="size-3.5" />
											Send test email
										</DisabledActionButton>
									)}
								</div>
							</CardHeader>
							<CardContent className="relative min-h-[40vh]" aria-busy={isSwitching}>
								{isSwitching && shownPreview !== undefined ? (
									<div className="absolute top-3 right-9 z-10 flex items-center gap-1.5 rounded-full bg-background/90 px-2.5 py-1 text-xs text-muted-foreground shadow-sm">
										<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
										Rendering…
									</div>
								) : null}
								{shownPreview === undefined ? (
									<SkeletonRegion labels={EMAIL_PREVIEW_LOADING_LABELS}>
										<EmailPreviewBodySkeleton />
									</SkeletonRegion>
								) : (
									<div className={cn("transition-opacity duration-150 motion-reduce:transition-none", isSwitching && "opacity-60")}>
										<div className={cn("h-180 w-full", mode !== "preview" && "hidden")} aria-hidden={mode !== "preview"}>
											<iframe title={`${shownPreview.label} preview`} srcDoc={shownPreview.html} sandbox="" className="h-full w-full rounded-lg border bg-background" />
										</div>
										<div className={cn("space-y-2", mode !== "html" && "hidden")} aria-hidden={mode !== "html"}>
											<div className="flex items-center gap-2 border-b pb-2 text-xs text-muted-foreground">
												<FileCode2 className="size-3.5" />
												Rendered HTML document — open in your mail client or copy to test.
											</div>
											<pre className="max-h-180 overflow-auto rounded-lg bg-muted/40 p-4 font-mono text-xs leading-relaxed text-foreground">{shownPreview.html}</pre>
										</div>
										<div className={cn(mode !== "text" && "hidden")} aria-hidden={mode !== "text"}>
											<pre className="max-h-180 overflow-auto rounded-lg bg-muted/40 p-4 font-mono text-xs leading-relaxed text-foreground">{shownPreview.text}</pre>
										</div>
									</div>
								)}
							</CardContent>
						</Card>
					)}
				</div>
			</div>
		</div>
	);
}
