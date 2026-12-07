"use client";

// ============================================
// forms/magic-link-step.tsx - the login form's "email me a sign-in link" step (@kit/magic-link)
// ============================================
// Presentational and controlled: the login form owns the state and the calls. First the email; once a link is sent,
// a note to check the inbox and the six-digit code field for signing in on this device from an email opened elsewhere.

import { MAGIC_LINK_CODE_LENGTH } from "@kit/magic-link/contracts";
import { Button } from "@workspace/ui/components/button";
import { FormShell } from "@workspace/ui/components/form-shell";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { type JSX, type Ref } from "react";

/** Where the magic-link step is: asking for the email, or waiting for the link (or its code). */
export type MagicLinkStage = "email" | "sent";

/** The wording of the step, in one place (tests and translations read it here). */
export const MAGIC_LINK_LABELS = {
	emailMeALink: "Email me a sign-in link",
	sendLink: "Send sign-in link",
	sending: "Sending...",
	signIn: "Sign in",
	signingIn: "Signing in...",
	usePassword: "Use password instead",
	useDifferentEmail: "Use a different email",
	codeLabel: "Sign-in code",
	sentNote: "If an account exists for this email, we've sent a sign-in link. It works once, for 15 minutes.",
	codeNote: "Opened the email on another device? Enter its 6-digit code here.",
	redeeming: "Signing you in with your link...",
};

export interface MagicLinkStepProps {
	readonly stage: MagicLinkStage;
	readonly email: string;
	readonly code: string;
	readonly emailPlaceholder: string;
	readonly error: string | null;
	readonly isLoading: boolean;
	readonly codeInputRef: Ref<HTMLInputElement>;
	readonly onEmailChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
	readonly onCodeChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
	readonly onRequest: (event: React.SyntheticEvent<HTMLFormElement>) => void;
	readonly onRedeemCode: (event: React.SyntheticEvent<HTMLFormElement>) => void;
	readonly onUsePassword: () => void;
	readonly onUseDifferentEmail: () => void;
}

export function MagicLinkStep({
	stage,
	email,
	code,
	emailPlaceholder,
	error,
	isLoading,
	codeInputRef,
	onEmailChange,
	onCodeChange,
	onRequest,
	onRedeemCode,
	onUsePassword,
	onUseDifferentEmail,
}: MagicLinkStepProps): JSX.Element {
	if (stage === "email") {
		return (
			<>
				<FormShell
					error={error}
					isLoading={isLoading}
					submitLabel={MAGIC_LINK_LABELS.sendLink}
					loadingLabel={MAGIC_LINK_LABELS.sending}
					submitClassName="h-11"
					onSubmit={onRequest}>
					<Input
						id="magic-link-email"
						label="Email"
						type="email"
						placeholder={emailPlaceholder}
						value={email}
						onChange={onEmailChange}
						required
						autoComplete="email"
						className="h-11"
					/>
				</FormShell>
				<div className="mt-4 text-center">
					<Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={onUsePassword}>
						{MAGIC_LINK_LABELS.usePassword}
					</Button>
				</div>
			</>
		);
	}

	return (
		<>
			<FormShell
				error={error}
				isLoading={isLoading}
				submitLabel={MAGIC_LINK_LABELS.signIn}
				loadingLabel={MAGIC_LINK_LABELS.signingIn}
				submitClassName="h-11"
				onSubmit={onRedeemCode}>
				<div className="space-y-3 text-center">
					<p role="status" className="rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-foreground">
						{MAGIC_LINK_LABELS.sentNote}
					</p>
					<p className="text-sm text-muted-foreground">{MAGIC_LINK_LABELS.codeNote}</p>
					<Label htmlFor="magic-link-code" className="sr-only">
						{MAGIC_LINK_LABELS.codeLabel}
					</Label>
					<Input
						id="magic-link-code"
						ref={codeInputRef}
						inputMode="numeric"
						autoComplete="one-time-code"
						placeholder="000000"
						value={code}
						onChange={onCodeChange}
						className="h-11 text-center text-lg tracking-[0.3em]"
						maxLength={MAGIC_LINK_CODE_LENGTH}
					/>
				</div>
			</FormShell>
			<div className="mt-4 flex justify-center gap-4">
				<Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={onUseDifferentEmail}>
					{MAGIC_LINK_LABELS.useDifferentEmail}
				</Button>
				<Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={onUsePassword}>
					{MAGIC_LINK_LABELS.usePassword}
				</Button>
			</div>
		</>
	);
}
