// ============================================
// Turn on 2FA / generate new backup codes from Security (§10.5, §10.10)
// ============================================
// `?mode=setup` turns two-factor authentication on; `?mode=rotate` issues a new
// secret and new backup codes. The mode is a route param, parsed with zod.

import { apiRouter } from "@workspace/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import * as React from "react";
import { z } from "zod";

import { Screen } from "../../../components/screen";
import { TwoFactorEnrollment, TwoFactorEnrollmentModeSchema, useRefreshSession } from "../../../contexts/identity";
import { useRouteParams } from "../../../lib/route-params";
import { ROUTES } from "../../../runtime/routes";

export const TwoFactorSetupRouteParamsSchema = z.object({ mode: TwoFactorEnrollmentModeSchema.default("setup") });

export default function TwoFactorSetupScreen(): React.JSX.Element {
	const params = useRouteParams(TwoFactorSetupRouteParamsSchema);
	const mode = params?.mode ?? "setup";
	const router = useRouter();
	const queryClient = useQueryClient();
	const refreshSession = useRefreshSession();

	const finish = React.useCallback(async (): Promise<string | null> => {
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: apiRouter.auth.me.scopeKey(undefined) }),
			queryClient.invalidateQueries({ queryKey: apiRouter.auth.twoFactorBackupCodesRemaining.scopeKey(undefined) }),
		]);
		// Back to Security. Opened straight from a link, the settings stack holds its index under this screen (not
		// Security), so `back()` would land on Settings: `dismissTo` goes back to Security if it is there, else opens it.
		router.dismissTo(ROUTES.security);
		return null;
	}, [queryClient, router]);

	return (
		<Screen>
			<TwoFactorEnrollment mode={mode} afterTokenVersionBump={refreshSession} onComplete={finish} completeLabel="Done" />
		</Screen>
	);
}
