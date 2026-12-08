// How a signup referral code is SHOWN, never how it is stored or typed. The code stays one unbroken run of
// alphabet characters (ADR 035): the API rejects anything else, so the groups are drawn with spacing, not with a
// separator character a customer might copy or retype.

/** A code split for reading: two halves, the first one character longer when the length is odd. */
export interface ReferralCodeGroups {
	readonly head: string;
	readonly tail: string;
}

/** Splits a code into two halves so "QEGYE7RH" reads as "QEGY E7RH" — easier to read aloud and to check. */
export function groupReferralCode(code: string): ReferralCodeGroups {
	const middle = Math.ceil(code.length / 2);
	return { head: code.slice(0, middle), tail: code.slice(middle) };
}
