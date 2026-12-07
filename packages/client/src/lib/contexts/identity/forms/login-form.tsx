// ============================================
// lib/contexts/identity/forms/login-form.tsx
// Shared, prop-driven login form for BOTH apps.
//
// The web and admin apps previously shipped near-identical copies (~140 lines
// each) that differed only in the endpoint, an admin-access gate, and a couple
// of defaults. `mode` collapses all of that into one component (the shared auth
// forms live in `@workspace/client` — see docs/technical/architecture.md §1).
//
// The heading/subtitle/logo now live on the shared `AuthLayout` (split-screen
// shell); this component is the form itself — email + password fields, the
// submit button, the second-factor / email-verification steps, the passkey,
// magic-link and social sign-ins (a social button shows only for a provider
// the deployment configured) and the optional demo accounts.
// ============================================
"use client";

import {
	APP_LINKS,
	BACKUP_CODE_LENGTH,
	firstIssueMessage,
	MagicLinkRequestSchema,
	normalizeBackupCodeInput,
	TOTP_CODE_LENGTH,
	type ApiResponseMeta,
	type LoginClientResponse,
	type CaughtValue,
	type LoginRestrictedEnrollmentClientResponse,
	type SocialProvider,
	type UserResponse,
} from "@workspace/shared";
import { Button } from "@workspace/ui/components/button";
import { FormShell } from "@workspace/ui/components/form-shell";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { PasswordInput } from "@workspace/ui/components/password-input";
import { PasswordStrengthMeter } from "@workspace/ui/components/password-strength-meter";
import { Separator } from "@workspace/ui/components/separator";
import { MAGIC_LINK_CODE_LENGTH } from "@kit/magic-link/contracts";
import { KeyRound, Mail } from "lucide-react";
import Link from "next/link";
import { useProgressRouter } from "../../../navigation/use-progress-router";
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";

import { resolveAuthErrorMessage } from "../../../api/error-messages";
import { isLoginRestrictedEnrollment, isLoginSuccess, isLoginTwoFactorPending, isLoginVerificationPending } from "./login-response";
import { getEnrollmentRedirectPath } from "../edge/restricted-session";
import { markEnrollmentMessage } from "../session/enrollment-message";
import { useAuth } from "../index";
import { DemoAccountButton, DemoInfoBox } from "./login-form-demo";
import { passkeyBrowserErrorMessage } from "../passkeys/passkey-browser-messages";
import { usePasskeysSupported } from "../passkeys/use-passkeys-supported";
import { PASSKEYS_LABELS } from "../passkeys/passkeys-labels";
import { usePasskeySignIn, type PasskeyLoginAnswer } from "../passkeys/use-passkey-sign-in";
import type { DemoAccount, LoginFormProps } from "./login-form-types";
import { MAGIC_LINK_LABELS, MagicLinkStep, type MagicLinkStage } from "./magic-link-step";
import { useMagicLinkSignIn } from "./use-magic-link-sign-in";
import { SOCIAL_SIGN_IN_LABELS } from "./social-sign-in";
import { SocialSignInButtons } from "./social-sign-in-buttons";
import { useSocialSignIn, type SocialCallbackResult } from "./use-social-sign-in";
import type { OAuthCallback } from "@kit/api-client/auth";

import { passwordStrength } from "../password";
import { catchCaught } from "../../../caught";
import { appRoute } from "../../../navigation/app-route";

export type { DemoAccount, LoginFormMode, LoginFormProps } from "./login-form-types";

/** The digits typed into a one-time-code field, at most one code long. */
function sanitizeNumericCode(value: string): string {
	return value.replace(/\D/g, "").slice(0, TOTP_CODE_LENGTH);
}

/** A login step's answer: the response body plus the envelope `meta` it came with. */
interface LoginStepAnswer {
	readonly data: LoginClientResponse;
	readonly meta: ApiResponseMeta;
}

/** A failed step's message: the browser's own words for a passkey prompt, the API's catalog for the rest. */
function signInErrorMessage(error: CaughtValue): string {
	return (error instanceof Error ? passkeyBrowserErrorMessage(error) : null) ?? resolveAuthErrorMessage(error);
}

export function LoginForm({
	emailPlaceholder,
	defaultEmail,
	redirectPath,
	demoAccounts,
	footer,
	mode = "web",
	requireAdminAccess = mode === "admin",
	forgotPasswordHref = APP_LINKS.auth.forgotPassword,
	magicLinkToken,
	socialCallback,
	socialLinkedPath,
}: LoginFormProps): JSX.Element {
	const [email, setEmail] = useState(defaultEmail ?? "");
	// The magic-link step, when chosen instead of the password: asking for the email, then waiting for the link or its code.
	const [magicLinkStage, setMagicLinkStage] = useState<MagicLinkStage | null>(null);
	const [magicLinkCode, setMagicLinkCode] = useState("");
	// While the link this page was opened from is being redeemed.
	const [isRedeemingLink, setIsRedeemingLink] = useState(magicLinkToken !== undefined);
	// While what a social provider sent back is being finished.
	const [isFinishingSocial, setIsFinishingSocial] = useState(socialCallback !== undefined);
	// The provider this tab is leaving for (its button reads as in progress until the page goes).
	const [pendingProvider, setPendingProvider] = useState<SocialProvider | null>(null);
	const [password, setPassword] = useState("");
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [twoFactorTempToken, setTwoFactorTempToken] = useState<string | null>(null);
	const [twoFactorCode, setTwoFactorCode] = useState("");
	const [twoFactorUseBackupCode, setTwoFactorUseBackupCode] = useState(false);
	// Whether the account has a passkey it may finish this sign-in with (the API's `passkeyAvailable`).
	const [twoFactorPasskeyAvailable, setTwoFactorPasskeyAvailable] = useState(false);
	// WebAuthn needs a browser (never the server render) and a secure context.
	const canUsePasskeys = usePasskeysSupported();
	const [backupCode, setBackupCode] = useState("");
	const [verificationId, setVerificationId] = useState<string | null>(null);
	const [verificationCode, setVerificationCode] = useState("");
	const router = useProgressRouter();
	// The one-time-code field of the current step. When the form switches to a
	// code step (email verification, authenticator, backup code) focus moves to
	// it, so keyboard and screen-reader users land where the new step starts.
	// The first step does not grab focus on page load.
	const codeInputRef = useRef<HTMLInputElement>(null);
	const isCodeStep: boolean = verificationId !== null || twoFactorTempToken !== null || magicLinkStage === "sent";
	useEffect((): void => {
		if (isCodeStep) {
			codeInputRef.current?.focus();
		}
	}, [isCodeStep, twoFactorUseBackupCode]);
	// The first step: the password (or the magic-link email), before any code step began.
	const isFirstStep: boolean = verificationId === null && twoFactorTempToken === null && magicLinkStage === null;
	const { api, login: authLogin } = useAuth();

	const resolvedPlaceholder: string = emailPlaceholder ?? (mode === "admin" ? "admin@example.com" : "m@example.com");
	const resolvedRedirect: string = redirectPath ?? (mode === "admin" ? "/" : "/hello");

	const navigateAfterLogin = useCallback(
		(targetPath: string): void => {
			if (mode === "merchant") {
				router.push(appRoute(targetPath));
				router.refresh();
				return;
			}
			router.push(appRoute(targetPath));
		},
		[mode, router],
	);

	const handleEmailChange = useCallback((e: React.ChangeEvent<HTMLInputElement>): void => {
		setEmail(e.target.value);
	}, []);

	const handlePasswordChange = useCallback((e: React.ChangeEvent<HTMLInputElement>): void => {
		setPassword(e.target.value);
	}, []);

	// The admin panel has its own sign-in endpoint (its gate); every app's `X-Client-Type` travels on every call (F-02),
	// which is what gives each app its isolated cookie set — so merchant and web share `login`.
	const loginProcedure = mode === "admin" ? api.auth.adminLogin : api.auth.login;
	const loginMutation = loginProcedure.useMutation();
	const twoFactorMutation = api.auth.loginTwoFactor.useMutation();
	const backupCodeMutation = api.auth.loginBackupCode.useMutation();
	const verifyLoginMutation = api.auth.verifyLogin.useMutation();
	const passkeySignIn = usePasskeySignIn();
	const magicLinkSignIn = useMagicLinkSignIn();
	const socialSignIn = useSocialSignIn();

	// Live password-strength feedback while typing (#27).
	const strength = useMemo(() => passwordStrength(password), [password]);

	// The actual login call — shared by the form submit and the demo buttons.
	const completeAuthenticatedLogin = useCallback(
		(data: { readonly user: UserResponse }, meta: ApiResponseMeta): void => {
			if (requireAdminAccess && !data.user.hasAdminAccess) {
				setError("Admin access required. This account does not have administrator privileges.");
				return;
			}

			authLogin(data.user, meta);
			navigateAfterLogin(resolvedRedirect);
		},
		[authLogin, navigateAfterLogin, requireAdminAccess, resolvedRedirect],
	);

	const completeRestrictedEnrollment = useCallback(
		(response: LoginRestrictedEnrollmentClientResponse, meta: ApiResponseMeta): void => {
			if (response.user !== undefined) {
				authLogin(response.user, meta);
			}

			markEnrollmentMessage(response.message);
			navigateAfterLogin(getEnrollmentRedirectPath(mode, response.enrollmentReason, response.tenantSlug));
		},
		[authLogin, mode, navigateAfterLogin],
	);

	const handleLoginResponse = useCallback(
		({ data: response, meta }: LoginStepAnswer): void => {
			if (isLoginTwoFactorPending(response)) {
				setTwoFactorTempToken(response.tempToken);
				setTwoFactorPasskeyAvailable(response.passkeyAvailable);
				setTwoFactorUseBackupCode(false);
				setBackupCode("");
				setVerificationId(null);
				setError(null);
				return;
			}

			if (isLoginVerificationPending(response)) {
				setVerificationId(response.verificationId);
				setTwoFactorTempToken(null);
				setError(null);
				return;
			}

			if (isLoginRestrictedEnrollment(response)) {
				completeRestrictedEnrollment(response, meta);
				return;
			}

			if (!isLoginSuccess(response)) {
				setError("Unexpected login response. Please try again.");
				return;
			}

			completeAuthenticatedLogin(response, meta);
		},
		[completeAuthenticatedLogin, completeRestrictedEnrollment],
	);

	const performLogin = useCallback(
		(emailValue: string, passwordValue: string): void => {
			setIsLoading(true);
			setError(null);

			void catchCaught(
				loginMutation.mutateAsync({ email: emailValue, password: passwordValue }).then((answer): void => {
					handleLoginResponse(answer);
				}),
				(err): void => {
					// The API's canonical error code → a friendly message. A locked
					// account answers INVALID_CREDENTIALS by design (no account probing).
					setError(resolveAuthErrorMessage(err));
				},
			).finally((): void => {
				setIsLoading(false);
			});
		},
		[loginMutation, handleLoginResponse],
	);

	/** Runs one passkey ceremony and hands its answer to the same handler as every other step. */
	const runPasskeyStep = useCallback(
		(step: () => Promise<PasskeyLoginAnswer>): void => {
			setIsLoading(true);
			setError(null);
			void catchCaught(
				step().then((answer): void => {
					handleLoginResponse(answer);
				}),
				(err): void => {
					setError(signInErrorMessage(err));
				},
			).finally((): void => {
				setIsLoading(false);
			});
		},
		[handleLoginResponse],
	);

	const handlePasskeySignIn = useCallback((): void => {
		runPasskeyStep(passkeySignIn.signInWithPasskey);
	}, [passkeySignIn, runPasskeyStep]);

	// The second step exists only while the password step left a temp token, so its handlers exist only then too.
	const handlePasskeySecondFactor = useMemo(
		(): (() => void) | null =>
			twoFactorTempToken === null
				? null
				: (): void => {
						runPasskeyStep((): Promise<PasskeyLoginAnswer> => passkeySignIn.finishWithPasskey(twoFactorTempToken));
					},
		[passkeySignIn, runPasskeyStep, twoFactorTempToken],
	);

	const handleTwoFactorSubmit = useMemo(
		(): ((event: React.SyntheticEvent<HTMLFormElement>) => void) | null =>
			twoFactorTempToken === null
				? null
				: (event: React.SyntheticEvent<HTMLFormElement>): void => {
						event.preventDefault();

						setIsLoading(true);
						setError(null);

						if (twoFactorUseBackupCode) {
							if (backupCode.length !== BACKUP_CODE_LENGTH) {
								setIsLoading(false);
								return;
							}

							void catchCaught(
								backupCodeMutation.mutateAsync({ tempToken: twoFactorTempToken, backupCode }).then((answer): void => {
									handleLoginResponse(answer);
								}),
								(err): void => {
									setError(resolveAuthErrorMessage(err));
								},
							).finally((): void => {
								setIsLoading(false);
							});
							return;
						}

						if (twoFactorCode.length !== TOTP_CODE_LENGTH) {
							setIsLoading(false);
							return;
						}

						void catchCaught(
							twoFactorMutation.mutateAsync({ tempToken: twoFactorTempToken, token: twoFactorCode }).then((answer): void => {
								handleLoginResponse(answer);
							}),
							(err): void => {
								setError(resolveAuthErrorMessage(err));
							},
						).finally((): void => {
							setIsLoading(false);
						});
					},
		[backupCode, backupCodeMutation, handleLoginResponse, twoFactorCode, twoFactorMutation, twoFactorTempToken, twoFactorUseBackupCode],
	);

	const handleVerificationSubmit = useCallback(
		(event: React.SyntheticEvent<HTMLFormElement>): void => {
			event.preventDefault();
			if (verificationId === null || verificationCode.length !== TOTP_CODE_LENGTH) {
				return;
			}

			setIsLoading(true);
			setError(null);
			void catchCaught(
				verifyLoginMutation.mutateAsync({ verificationId, code: verificationCode }).then((answer): void => {
					handleLoginResponse(answer);
				}),
				(err): void => {
					setError(resolveAuthErrorMessage(err));
				},
			).finally((): void => {
				setIsLoading(false);
			});
		},
		[handleLoginResponse, verificationCode, verificationId, verifyLoginMutation],
	);

	const handleVerificationCodeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>): void => {
		setVerificationCode(sanitizeNumericCode(event.target.value));
	}, []);

	const handleTwoFactorCodeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>): void => {
		setTwoFactorCode(sanitizeNumericCode(event.target.value));
	}, []);

	const handleBackupCodeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>): void => {
		setBackupCode(normalizeBackupCodeInput(event.target.value));
	}, []);

	const handleUseAuthenticatorCode = useCallback((): void => {
		setTwoFactorUseBackupCode(false);
		setBackupCode("");
		setError(null);
	}, []);

	const handleUseBackupCode = useCallback((): void => {
		setTwoFactorUseBackupCode(true);
		setTwoFactorCode("");
		setError(null);
	}, []);

	// The link this page was opened from signs in once, as soon as the page mounts; a refused link leaves the
	// password form showing why, so the person can sign in another way or ask for a new link.
	const redeemedTokenRef = useRef<string | null>(null);
	useEffect((): void => {
		if (magicLinkToken === undefined || redeemedTokenRef.current === magicLinkToken) {
			return;
		}
		redeemedTokenRef.current = magicLinkToken;
		void catchCaught(
			magicLinkSignIn.redeemToken(magicLinkToken).then((answer): void => {
				handleLoginResponse(answer);
			}),
			(err): void => {
				setError(resolveAuthErrorMessage(err));
			},
		).finally((): void => {
			setIsRedeemingLink(false);
		});
	}, [handleLoginResponse, magicLinkSignIn, magicLinkToken]);

	// What a provider sent back is finished once, as soon as the page mounts: a sign-in continues as after a password, a
	// link goes back to the settings it was started from, and a refusal leaves the password form showing why.
	const finishedCallbackRef = useRef<OAuthCallback | null>(null);
	useEffect((): void => {
		if (socialCallback === undefined || finishedCallbackRef.current === socialCallback) {
			return;
		}
		finishedCallbackRef.current = socialCallback;
		void catchCaught(
			socialSignIn.finish(socialCallback).then((result: SocialCallbackResult): void => {
				if (result.kind === "linked") {
					navigateAfterLogin(socialLinkedPath ?? resolvedRedirect);
					return;
				}
				if (result.kind === "refused") {
					setError(result.message);
				} else {
					handleLoginResponse(result.answer);
				}
				setIsFinishingSocial(false);
			}),
			(err): void => {
				setError(resolveAuthErrorMessage(err));
				setIsFinishingSocial(false);
			},
		);
	}, [handleLoginResponse, navigateAfterLogin, resolvedRedirect, socialCallback, socialLinkedPath, socialSignIn]);

	const handleSocialStart = useCallback(
		(provider: SocialProvider): void => {
			setPendingProvider(provider);
			setError(null);
			void catchCaught(socialSignIn.start(provider), (err): void => {
				setError(resolveAuthErrorMessage(err));
				setPendingProvider(null);
			});
		},
		[socialSignIn],
	);

	const handleOpenMagicLink = useCallback((): void => {
		setMagicLinkStage("email");
		setError(null);
	}, []);

	const handleUsePassword = useCallback((): void => {
		setMagicLinkStage(null);
		setMagicLinkCode("");
		setError(null);
	}, []);

	const handleUseDifferentEmail = useCallback((): void => {
		setMagicLinkStage("email");
		setMagicLinkCode("");
		setError(null);
	}, []);

	const handleMagicLinkCodeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>): void => {
		setMagicLinkCode(sanitizeNumericCode(event.target.value));
	}, []);

	const handleMagicLinkRequest = useCallback(
		(event: React.SyntheticEvent<HTMLFormElement>): void => {
			event.preventDefault();
			const parsed = MagicLinkRequestSchema.safeParse({ email });
			if (!parsed.success) {
				setError(firstIssueMessage(parsed.error, "Invalid email address"));
				return;
			}
			setIsLoading(true);
			setError(null);
			void catchCaught(
				magicLinkSignIn.requestLink(parsed.data.email).then((): void => {
					setMagicLinkStage("sent");
				}),
				(err): void => {
					setError(resolveAuthErrorMessage(err));
				},
			).finally((): void => {
				setIsLoading(false);
			});
		},
		[email, magicLinkSignIn],
	);

	const handleMagicLinkCodeRedeem = useCallback(
		(event: React.SyntheticEvent<HTMLFormElement>): void => {
			event.preventDefault();
			if (magicLinkCode.length !== MAGIC_LINK_CODE_LENGTH) {
				return;
			}
			setIsLoading(true);
			setError(null);
			void catchCaught(
				magicLinkSignIn.redeemCode(email, magicLinkCode).then((answer): void => {
					handleLoginResponse(answer);
				}),
				(err): void => {
					setError(resolveAuthErrorMessage(err));
				},
			).finally((): void => {
				setIsLoading(false);
			});
		},
		[email, handleLoginResponse, magicLinkCode, magicLinkSignIn],
	);

	const handleFormSubmit = useCallback(
		(event: React.SyntheticEvent<HTMLFormElement>): void => {
			event.preventDefault();
			performLogin(email, password);
		},
		[email, password, performLogin],
	);

	const handleDemoSelect = useCallback(
		(account: DemoAccount): void => {
			// Fill the fields so the user sees what's being submitted, then log in.
			setEmail(account.email);
			setPassword(account.password);
			performLogin(account.email, account.password);
		},
		[performLogin],
	);

	return (
		<>
			{verificationId !== null ? (
				<FormShell error={error} isLoading={isLoading} submitLabel="Verify sign-in" loadingLabel="Verifying..." submitClassName="h-11" onSubmit={handleVerificationSubmit}>
					<div className="space-y-2 text-center">
						<p className="text-sm text-muted-foreground">
							Enter the <strong>6-digit code from your email</strong> — not your authenticator app. Check spam or Promotions if you do not see it.
						</p>
						<p className="text-xs text-muted-foreground">Use the code from your most recent sign-in attempt. Requesting a new code invalidates older ones.</p>
						<Label htmlFor="verification-code" className="sr-only">
							Verification code
						</Label>
						<Input
							id="verification-code"
							ref={codeInputRef}
							inputMode="numeric"
							autoComplete="one-time-code"
							placeholder="000000"
							value={verificationCode}
							onChange={handleVerificationCodeChange}
							className="h-11 text-center text-lg tracking-[0.3em]"
							maxLength={TOTP_CODE_LENGTH}
						/>
					</div>
				</FormShell>
			) : handleTwoFactorSubmit !== null ? (
				<FormShell
					error={error}
					isLoading={isLoading}
					submitLabel={twoFactorUseBackupCode ? "Verify backup code" : "Verify code"}
					loadingLabel="Verifying..."
					submitClassName="h-11"
					onSubmit={handleTwoFactorSubmit}>
					<div className="space-y-2 text-center">
						{twoFactorUseBackupCode ? (
							<p className="text-sm text-muted-foreground">
								Enter one of your <strong>{BACKUP_CODE_LENGTH}-character backup codes</strong> (letters A–Z and digits 2–9, excluding ambiguous characters).
							</p>
						) : (
							<p className="text-sm text-muted-foreground">
								Enter the <strong>6-digit code from your authenticator app</strong> (Google Authenticator, 1Password, etc.).
							</p>
						)}
						{twoFactorUseBackupCode ? (
							<>
								<Label htmlFor="backup-code" className="sr-only">
									Backup code
								</Label>
								<Input
									id="backup-code"
									ref={codeInputRef}
									autoComplete="one-time-code"
									placeholder="23456789ABCDEFGH"
									value={backupCode}
									onChange={handleBackupCodeChange}
									className="h-11 text-center font-mono text-sm tracking-widest"
									maxLength={BACKUP_CODE_LENGTH}
								/>
							</>
						) : (
							<>
								<Label htmlFor="two-factor-code" className="sr-only">
									Authenticator code
								</Label>
								<Input
									id="two-factor-code"
									ref={codeInputRef}
									inputMode="numeric"
									autoComplete="one-time-code"
									placeholder="000000"
									value={twoFactorCode}
									onChange={handleTwoFactorCodeChange}
									className="h-11 text-center text-lg tracking-[0.3em]"
									maxLength={TOTP_CODE_LENGTH}
								/>
							</>
						)}
						<Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={twoFactorUseBackupCode ? handleUseAuthenticatorCode : handleUseBackupCode}>
							{twoFactorUseBackupCode ? "Use authenticator code instead" : "Use a backup code instead"}
						</Button>
						{handlePasskeySecondFactor !== null && twoFactorPasskeyAvailable && canUsePasskeys ? (
							<div className="space-y-2 border-t pt-3">
								<p className="text-sm text-muted-foreground">{PASSKEYS_LABELS.passkeySecondStep}</p>
								<Button type="button" variant="outline" className="h-11 w-full" onClick={handlePasskeySecondFactor} disabled={isLoading}>
									<KeyRound aria-hidden="true" />
									{PASSKEYS_LABELS.usePasskeyInstead}
								</Button>
							</div>
						) : null}
					</div>
				</FormShell>
			) : magicLinkStage !== null ? (
				<MagicLinkStep
					stage={magicLinkStage}
					email={email}
					code={magicLinkCode}
					emailPlaceholder={resolvedPlaceholder}
					error={error}
					isLoading={isLoading}
					codeInputRef={codeInputRef}
					onEmailChange={handleEmailChange}
					onCodeChange={handleMagicLinkCodeChange}
					onRequest={handleMagicLinkRequest}
					onRedeemCode={handleMagicLinkCodeRedeem}
					onUsePassword={handleUsePassword}
					onUseDifferentEmail={handleUseDifferentEmail}
				/>
			) : isRedeemingLink || isFinishingSocial ? (
				<p role="status" className="py-6 text-center text-sm text-muted-foreground">
					{isRedeemingLink ? MAGIC_LINK_LABELS.redeeming : SOCIAL_SIGN_IN_LABELS.completing}
				</p>
			) : (
				<FormShell error={error} isLoading={isLoading} submitLabel="Sign in" loadingLabel="Signing in..." submitClassName="h-11" onSubmit={handleFormSubmit}>
					<Input
						id="email"
						label="Email"
						type="email"
						placeholder={resolvedPlaceholder}
						value={email}
						onChange={handleEmailChange}
						required
						autoComplete="email"
						className="h-11"
					/>
					<div className="space-y-2">
						<PasswordInput
							id="password"
							label="Password"
							placeholder="Enter your password"
							value={password}
							onChange={handlePasswordChange}
							required
							autoComplete="current-password"
							className="h-11"
						/>
						{forgotPasswordHref === null ? null : (
							<div className="flex justify-end">
								<Link href={appRoute(forgotPasswordHref)} className="text-sm font-medium text-primary hover:underline">
									Forgot password?
								</Link>
							</div>
						)}
						<PasswordStrengthMeter score={strength.score} label={strength.label} percent={strength.percent} criteria={strength.criteria} />
					</div>
				</FormShell>
			)}

			{isFirstStep && !isRedeemingLink && !isFinishingSocial ? (
				<div className="mt-4 space-y-4">
					<div className="flex items-center gap-3 text-xs text-muted-foreground">
						<Separator className="flex-1" />
						<span>{PASSKEYS_LABELS.or}</span>
						<Separator className="flex-1" />
					</div>
					<SocialSignInButtons providers={socialSignIn.providers} pendingProvider={pendingProvider} disabled={isLoading} onSelect={handleSocialStart} />
					{canUsePasskeys ? (
						<Button type="button" variant="outline" className="h-11 w-full" onClick={handlePasskeySignIn} disabled={isLoading}>
							<KeyRound aria-hidden="true" />
							{isLoading ? PASSKEYS_LABELS.signingInWithPasskey : PASSKEYS_LABELS.signInWithPasskey}
						</Button>
					) : null}
					<Button type="button" variant="outline" className="h-11 w-full" onClick={handleOpenMagicLink} disabled={isLoading}>
						<Mail aria-hidden="true" />
						{MAGIC_LINK_LABELS.emailMeALink}
					</Button>
				</div>
			) : null}

			{twoFactorTempToken === null && demoAccounts !== undefined && demoAccounts.length > 0 ? (
				<div className="mt-4">
					<Separator />
					<div className="mt-4 text-center">
						<p className="mb-3 text-sm text-muted-foreground">Try demo accounts:</p>
						<div className="space-y-2">
							{demoAccounts.map((account) => (
								<DemoAccountButton key={account.email} account={account} disabled={isLoading} onSelect={handleDemoSelect} />
							))}
						</div>

						<DemoInfoBox accounts={demoAccounts} />
					</div>
				</div>
			) : null}

			{twoFactorTempToken === null && footer ? <div className="mt-6">{footer}</div> : null}
		</>
	);
}
