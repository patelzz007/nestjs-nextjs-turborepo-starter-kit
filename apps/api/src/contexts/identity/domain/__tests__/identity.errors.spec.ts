import { describe, expect, it } from "vitest";

import {
	AccountDeletedError,
	EmailAlreadyRegisteredError,
	EmailAlreadyVerifiedError,
	IDENTITY_ERROR_CODES,
	LoginVerificationSessionInvalidError,
	MfaChallengeNotFoundError,
	MfaRecoveryNotFoundError,
	RefreshAccountMissingError,
} from "../errors/identity.errors";

describe("identity domain errors", () => {
	it("each names itself, carries its identity code, and says what was refused", () => {
		const cases = [
			{ error: new EmailAlreadyVerifiedError(), code: IDENTITY_ERROR_CODES.conflict, message: "Email already verified" },
			{ error: new EmailAlreadyRegisteredError(), code: IDENTITY_ERROR_CODES.emailTaken, message: "An account with that email already exists" },
			{ error: new MfaChallengeNotFoundError(), code: IDENTITY_ERROR_CODES.unauthorized, message: "Invalid or expired MFA challenge" },
			{ error: new LoginVerificationSessionInvalidError(), code: IDENTITY_ERROR_CODES.unauthorized, message: "Invalid verification session" },
			{ error: new MfaRecoveryNotFoundError(), code: IDENTITY_ERROR_CODES.notFound, message: "MFA recovery request not found" },
			{ error: new RefreshAccountMissingError(), code: IDENTITY_ERROR_CODES.userNotFound, message: "User account no longer exists. Please log in again." },
			{ error: new AccountDeletedError(), code: IDENTITY_ERROR_CODES.accountDeleted, message: "Account has been deleted. Please contact support." },
		];

		for (const { error, code, message } of cases) {
			expect(error.name).toBe(error.constructor.name);
			expect(error.code).toBe(code);
			expect(error.message).toBe(message);
		}
	});
});
