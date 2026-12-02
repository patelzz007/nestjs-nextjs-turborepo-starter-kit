"use client";

import { toastMessage } from "@workspace/ui/components/toast";
import { useEffect } from "react";

import { consumeEmailVerifiedToast } from "./verified-toast";

/**
 * Shows the one-time "email verified" toast the verify page left behind. The
 * session was already rotated and re-read by the verify page itself
 * (`VerifyEmailView`), so nothing is synced again here. The flag is consumed
 * on first read, so a second run of the effect (Strict Mode) finds nothing.
 */
export function useEmailVerifiedToast(): void {
	useEffect((): void => {
		if (!consumeEmailVerifiedToast()) {
			return;
		}

		toastMessage.success({
			title: "Email verified",
			description: "Your email address has been successfully verified.",
		});
	}, []);
}
