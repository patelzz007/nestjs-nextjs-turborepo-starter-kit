import { Logger } from "@nestjs/common";
import { HibpBreachedPasswordCheck, HibpClient, SkippedBreachedPasswordCheck } from "@kit/password";

import type { PasswordBreachCheck } from "../../../../config/api-env.fields";
import type { BreachedPasswordCheckPort } from "../../application/ports/breached-password.port";

/**
 * The breached-password check `PASSWORD_BREACH_CHECK` names, from `@kit/password`: `hibp` sends only the first 5
 * characters of the password's SHA-1 (with padding) and fails open, logging why; `off` skips the check.
 */
export function breachedPasswordCheckFor(setting: PasswordBreachCheck, client: HibpClient | null = null): BreachedPasswordCheckPort {
	switch (setting) {
		case "hibp": {
			const logger = new Logger("HibpBreachedPasswordCheck");
			return new HibpBreachedPasswordCheck(client ?? new HibpClient(), (reason: string): void => {
				logger.warn({ event: "auth.password_breach_check.unavailable", reason });
			});
		}
		case "off":
			return new SkippedBreachedPasswordCheck();
	}
}
