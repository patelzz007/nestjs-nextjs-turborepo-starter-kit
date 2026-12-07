// ============================================
// Social sign-in's return (@kit/social-sign-in) — the deep link `<scheme>://auth/social/callback?state=&code=`
// ============================================
// The provider sends the person back here from the browser. The screen finishes the sign-in once, with the binding
// this app run kept, and hands the answer to the same step handler as a password's: a session (the root guard then
// moves the app), or the second factor and the new-device code as usual. A refusal says why, with the way back.

import { CaughtValueSchema } from "@workspace/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as React from "react";
import { Text } from "react-native";
import { withRootGate } from "../../../../runtime/root-navigator";

import { AuthPage } from "../../../../components/auth-page";
import { Alert } from "@workspace/ui-native/components/alert";
import { TextLink } from "@workspace/ui-native/components/text-link";
import { SOCIAL_SIGN_IN_COPY, SocialCallbackParamsSchema, useSignInStepHandler, useSocialSignIn } from "../../../../contexts/identity";
import { caughtError, errorMessageOf } from "../../../../lib/error-messages";
import { ROUTES } from "../../../../runtime/routes";

function SocialCallbackScreen(): React.JSX.Element {
	const router = useRouter();
	const params = useLocalSearchParams();
	const handleStep = useSignInStepHandler();
	const social = useSocialSignIn();
	const [failure, setFailure] = React.useState<string | null>(null);
	// The deep link is finished once, however often the screen renders.
	const startedRef = React.useRef(false);

	React.useEffect((): void => {
		if (startedRef.current) {
			return;
		}
		startedRef.current = true;
		void (async (): Promise<void> => {
			try {
				const finished = await social.finish(SocialCallbackParamsSchema.parse(params));
				setFailure(finished.kind === "refused" ? finished.message : await handleStep(finished.response));
			} catch (error) {
				setFailure(errorMessageOf(caughtError(CaughtValueSchema.safeParse(error).data)));
			}
		})();
	}, [handleStep, params, social]);

	const backToSignIn = React.useCallback((): void => {
		router.replace(ROUTES.signIn);
	}, [router]);

	return (
		<AuthPage title={SOCIAL_SIGN_IN_COPY.callbackTitle} footer={<TextLink label={SOCIAL_SIGN_IN_COPY.backToSignIn} onPress={backToSignIn} />}>
			{failure === null ? (
				<Text accessibilityLiveRegion="polite" className="text-body text-center text-muted-foreground">
					{SOCIAL_SIGN_IN_COPY.completing}
				</Text>
			) : (
				<Alert tone="error" message={failure} />
			)}
		</AuthPage>
	);
}

export default withRootGate(["auth"], SocialCallbackScreen);
