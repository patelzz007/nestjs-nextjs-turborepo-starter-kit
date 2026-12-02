// ============================================
// Verify your email — a restricted session's only screen
// ============================================
// The account's email is not verified yet, so the API issued a session
// restricted to that step. Verification finishes on the web page the emailed
// link opens (§10.4); afterwards a refresh turns the session into a full one.

import { CaughtValueSchema } from "@workspace/shared";
import * as React from "react";
import { withRootGate } from "../../../runtime/root-navigator";

import { AuthPage } from "../../../components/auth-page";
import { Alert } from "@workspace/ui-native/components/alert";
import { Button } from "@workspace/ui-native/components/button";
import { TextLink } from "@workspace/ui-native/components/text-link";
import { useRefreshSession, useSignOut } from "../../../contexts/identity";
import { useApi } from "../../../lib/api-context";
import { caughtError, errorMessageOf } from "../../../lib/error-messages";

export const NOT_VERIFIED_YET_MESSAGE = "Your email isn't verified yet. Open the link we emailed you, then try again.";

function VerifyEmailScreen(): React.JSX.Element {
	const api = useApi();
	const refreshSession = useRefreshSession();
	const { signOut } = useSignOut();
	const me = api.auth.me.useQuery(undefined);
	const resend = api.auth.resendVerification.useMutation();
	const [message, setMessage] = React.useState<{ readonly tone: "error" | "success"; readonly text: string } | null>(null);
	const [checking, setChecking] = React.useState(false);

	const email = me.data?.data.email ?? null;

	const checkVerified = React.useCallback((): void => {
		setChecking(true);
		setMessage(null);
		const show = (error: string | null): void => {
			// Still restricted after the refresh: this screen stays, so say why.
			setMessage({ tone: "error", text: error ?? NOT_VERIFIED_YET_MESSAGE });
			setChecking(false);
		};
		refreshSession().then(show, (): void => {
			show(NOT_VERIFIED_YET_MESSAGE);
		});
	}, [refreshSession]);

	// The button is off until the address is known, so there is one address to send to.
	const resendLink = React.useCallback((): void => {
		[email]
			.filter((address: string | null): address is string => address !== null)
			.forEach((address: string): void => {
				setMessage(null);
				resend
					.mutateAsync({ email: address })
					.then((): void => {
						setMessage({ tone: "success", text: `We sent a new verification link to ${address}.` });
					})
					.catch((error: unknown): void => {
						setMessage({ tone: "error", text: errorMessageOf(caughtError(CaughtValueSchema.safeParse(error).data)) });
					});
			});
	}, [email, resend]);

	const handleSignOut = React.useCallback((): void => {
		void signOut();
	}, [signOut]);

	return (
		<AuthPage
			title="Verify your email"
			description={
				email === null
					? "Open the verification link we emailed you on any device, then come back here."
					: `Open the verification link we sent to ${email} on any device, then come back here.`
			}
			footer={<TextLink leadIn="Not you?" label="Sign out" role="button" onPress={handleSignOut} />}>
			{message === null ? null : <Alert tone={message.tone} message={message.text} />}
			<Button label="I've verified my email" onPress={checkVerified} loading={checking} />
			<Button label="Send the link again" variant="outline" onPress={resendLink} loading={resend.isPending} disabled={email === null} />
		</AuthPage>
	);
}

export default withRootGate(["verify-email"], VerifyEmailScreen);
