import { DomainError } from "../../../../platform/domain/errors/domain-error";
import { domainError } from "../../../../platform/domain/errors/domain-error-factory";
import type { DomainErrorCode } from "../../../../platform/domain/errors/error-codes";

// Fixed-message errors are one line over `domainError(code, message)` (plan A-10, Factory Method); an error that
// carries a value stays a hand-written subclass.

/** The reward cannot be shared: not published or live, not a consumer reward, or its referrals are off (404). */
export class RewardNotReferableError extends domainError("REFERRAL_REWARD_NOT_REFERABLE", "This reward cannot be shared right now.") {}

/** The referrer already holds the maximum number of unused links for this reward (409). */
export class ReferralLinkLimitReachedError extends DomainError {
	public readonly code: DomainErrorCode = "REFERRAL_LINK_LIMIT_REACHED";

	public constructor(limit: number) {
		super(`You already have ${String(limit)} unused links for this reward. Share one of those first.`);
	}
}

/** The link is unknown, no longer pending, or another person already used it (404). */
export class ReferralLinkInvalidError extends domainError("REFERRAL_LINK_INVALID", "This referral link is no longer valid.") {}

/** The caller opened their own referral link (409): nobody refers themselves. */
export class ReferralOwnLinkError extends domainError("REFERRAL_OWN_LINK", "You cannot use your own referral link.") {}
