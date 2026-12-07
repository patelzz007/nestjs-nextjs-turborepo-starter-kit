// ============================================
// Sign in with an emailed code (@kit/magic-link) — the password's alternative
// ============================================
// First the email (the API answers the same whether or not the account exists, and so does this screen), then the
// six-digit code from the email. The code's answer goes to the same step handler as a password's: a session, or the
// second factor and the new-device code as usual.

import { useForm } from "@tanstack/react-form";
import { CaughtValueSchema, MagicLinkCodeRedeemSchema, MagicLinkRequestSchema, type MagicLinkRequestInput } from "@workspace/shared";
import { useRouter } from "expo-router";
import * as React from "react";
import { withRootGate } from "../../../runtime/root-navigator";

import { AuthPage } from "../../../components/auth-page";
import { Alert } from "@workspace/ui-native/components/alert";
import { Button } from "@workspace/ui-native/components/button";
import { TextField } from "@workspace/ui-native/components/text-field";
import { TextLink } from "@workspace/ui-native/components/text-link";
import { MAGIC_LINK_COPY, useMagicLinkSignIn, useSignInStepHandler } from "../../../contexts/identity";
import { caughtError, errorMessageOf } from "../../../lib/error-messages";
import { visibleFieldError } from "../../../lib/form";
import { ROUTES } from "../../../runtime/routes";

const EMPTY_REQUEST: MagicLinkRequestInput = { email: "" };

function EmailLinkScreen(): React.JSX.Element {
	const router = useRouter();
	const handleStep = useSignInStepHandler();
	const magicLink = useMagicLinkSignIn();
	const [requestError, setRequestError] = React.useState<string | null>(null);
	const [sentTo, setSentTo] = React.useState<string | null>(null);
	const [code, setCode] = React.useState("");

	const form = useForm({
		defaultValues: EMPTY_REQUEST,
		validators: { onChange: MagicLinkRequestSchema },
		onSubmit: async ({ value }): Promise<void> => {
			setRequestError(null);
			const input = MagicLinkRequestSchema.parse(value);
			try {
				await magicLink.requestCode(input.email);
				setSentTo(input.email);
			} catch (error) {
				setRequestError(errorMessageOf(caughtError(CaughtValueSchema.safeParse(error).data)));
			}
		},
	});
	const submitEmail = React.useCallback((): void => {
		void form.handleSubmit();
	}, [form]);

	const submitCode = React.useCallback((): void => {
		const parsed = MagicLinkCodeRedeemSchema.safeParse({ email: sentTo, code });
		if (!parsed.success) {
			return;
		}
		setRequestError(null);
		void (async (): Promise<void> => {
			try {
				setRequestError(await handleStep(await magicLink.signInWithCode(parsed.data.email, parsed.data.code)));
			} catch (error) {
				setRequestError(errorMessageOf(caughtError(CaughtValueSchema.safeParse(error).data)));
			}
		})();
	}, [code, handleStep, magicLink, sentTo]);

	const useDifferentEmail = React.useCallback((): void => {
		setSentTo(null);
		setCode("");
		setRequestError(null);
	}, []);
	const backToSignIn = React.useCallback((): void => {
		router.replace(ROUTES.signIn);
	}, [router]);

	if (sentTo !== null) {
		return (
			<AuthPage
				title={MAGIC_LINK_COPY.codeTitle}
				description={MAGIC_LINK_COPY.codeDescription(sentTo)}
				footer={<TextLink label={MAGIC_LINK_COPY.differentEmail} onPress={useDifferentEmail} />}>
				{requestError === null ? null : <Alert tone="error" message={requestError} />}
				<TextField
					label={MAGIC_LINK_COPY.codeLabel}
					value={code}
					onChange={setCode}
					keyboardType="number-pad"
					autoComplete="one-time-code"
					textContentType="oneTimeCode"
					testID="email-link-code"
					returnKeyType="go"
					onSubmitEditing={submitCode}
				/>
				<Button label={MAGIC_LINK_COPY.signIn} onPress={submitCode} loading={magicLink.signingIn} testID="email-link-sign-in" />
			</AuthPage>
		);
	}

	return (
		<AuthPage
			title={MAGIC_LINK_COPY.requestTitle}
			description={MAGIC_LINK_COPY.requestDescription}
			footer={<TextLink label={MAGIC_LINK_COPY.backToSignIn} onPress={backToSignIn} />}>
			{requestError === null ? null : <Alert tone="error" message={requestError} />}
			<form.Field name="email">
				{(field): React.JSX.Element => (
					<TextField
						label="Email"
						value={field.state.value}
						onChange={field.handleChange}
						onBlur={field.handleBlur}
						error={visibleFieldError(field.state.meta)}
						keyboardType="email-address"
						autoCapitalize="none"
						autoCorrect={false}
						autoComplete="email"
						textContentType="emailAddress"
						testID="email-link-email"
						onSubmitEditing={submitEmail}
					/>
				)}
			</form.Field>
			<Button label={MAGIC_LINK_COPY.send} onPress={submitEmail} loading={magicLink.requesting} testID="email-link-send" />
		</AuthPage>
	);
}

export default withRootGate(["auth"], EmailLinkScreen);
