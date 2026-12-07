import { DomainError } from "../../../../platform/domain/errors/domain-error";
import { domainError } from "../../../../platform/domain/errors/domain-error-factory";

// Design (plan item A-10): fixed-message errors are one line, `class X extends domainError(code, message) {}`
// (Factory Method; the literal code type is kept). Errors that carry values stay hand-written.

/** Missing, deleted or someone else's claim — answered alike, so a claim id is no oracle. */
export class ClaimNotFoundError extends DomainError {
	public readonly code = "CLAIM_NOT_FOUND";

	public constructor(public readonly claimId: string) {
		super("Claim not found");
	}
}

/** The claim is redeemed, released or cancelled. */
export class ClaimNotActiveError extends DomainError {
	public readonly code = "CLAIM_NOT_ACTIVE";

	public constructor(public readonly claimId: string) {
		super("Claim is not active");
	}
}

/** The claim is past its expiry. */
export class ClaimExpiredError extends DomainError {
	public readonly code = "CLAIM_EXPIRED";

	public constructor(public readonly claimId: string) {
		super("Claim expired");
	}
}

/** The customer holds too many units right now, or keeps holding this reward without claiming it. */
export class ClaimHoldLimitReachedError extends domainError("CLAIM_HOLD_LIMIT_REACHED", "Too many rewards on hold; finish a claim or try again later") {}

/** The customer already holds as many live claims of the reward as `rules.maxUsePerUser` allows. */
export class ClaimLimitReachedError extends DomainError {
	public readonly code = "CLAIM_LIMIT_REACHED";

	public constructor(public readonly limit: number) {
		super(`You can hold at most ${String(limit)} claim(s) of this reward`, { limit });
	}
}

/** The customer has not accepted the current terms. */
export class LegalAcceptanceRequiredError extends domainError("LEGAL_ACCEPTANCE_REQUIRED", "Accept terms before claiming") {}

/** The reward asks for a phone OTP that was not given. */
export class OtpRequiredError extends domainError("OTP_REQUIRED", "OTP required for this phone number") {}

/** No live challenge for this phone and reward (none sent, expired, or already used). */
export class OtpMissingError extends domainError("OTP_INVALID", "OTP expired or missing") {}

/** The OTP is wrong. */
export class OtpInvalidError extends domainError("OTP_INVALID", "Invalid OTP") {}

/** Every attempt the challenge allows is used (D09). */
export class OtpAttemptsExhaustedError extends domainError("OTP_RATE_LIMITED", "Too many OTP attempts") {}

/** The signed-in account no longer exists. */
export class ClaimantNotFoundError extends domainError("USER_NOT_FOUND", "User not found") {}

/** A claim presented at checkout stopped being redeemable before the bill committed (a concurrent redemption or expiry won). */
export class ClaimNoLongerRedeemableError extends DomainError {
	public readonly code = "CLAIM_NOT_ACTIVE";

	public constructor(public readonly claimId: string) {
		super("Claim is not active");
	}
}

/** The merchant banned this customer from its rewards: a new claim is refused (the customer is told, the reason is not). */
export class ClaimCustomerBannedError extends domainError("CLAIM_CUSTOMER_BANNED", "This business no longer offers you its rewards") {}

/** The reward's merchant does not operate (suspended, banned or not yet live): answered like a missing reward, as the marketplace hides it. */
export class ClaimRewardUnavailableError extends DomainError {
	public readonly code = "REWARD_NOT_FOUND";

	public constructor(public readonly rewardId: string) {
		super("Reward not found");
	}
}
