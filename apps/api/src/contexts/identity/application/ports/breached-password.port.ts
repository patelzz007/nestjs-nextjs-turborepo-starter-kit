import type { BreachedPasswordVerdict } from "@kit/password";

/**
 * Whether a new password appears in a known data breach (enhancement 1.6), as `@kit/password` answers it: `clear` and
 * `breached` are answers; `unavailable` means the check couldn't be made and `skipped` that it is switched off
 * (`PASSWORD_BREACH_CHECK=off`). Only `breached` refuses the password: the check fails open, so an outage of the
 * breach service never locks people out of signing up or resetting.
 */
export type { BreachedPasswordVerdict };

export interface BreachedPasswordCheckPort {
	check(password: string): Promise<BreachedPasswordVerdict>;
}
