// Minor units (sen, cents) ↔ the decimal strings some gateways speak (`"599.00"`). Integer arithmetic only: an
// amount never passes through a floating-point number, so 0.1 + 0.2 can never become a charge of 0.30000000000000004.

/** Every currency the package settles has two decimal places. */
const MINOR_DIGITS = 2;
const MINOR_PER_MAJOR = 100n;
/** A non-negative decimal with at most two fractional digits: `599`, `599.5`, `599.00`. */
const DECIMAL_PATTERN = /^(?<major>\d+)(?:\.(?<minor>\d{1,2}))?$/u;

/**
 * A whole, non-negative amount in minor units as the decimal string a gateway expects: 59_900 → "599.00".
 *
 * **How to use:** `minorToDecimal(request.amountMinor)` when building a request body.
 * **Where to use:** adapters of gateways that take decimal amounts (HitPay, CHIP Send).
 * **Design:** SRP — one conversion, BigInt only (no floating point); fails fast on a value that is not a safe,
 * non-negative integer.
 */
export function minorToDecimal(amountMinor: number): string {
	if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
		throw new RangeError(`An amount in minor units is a whole, non-negative number: ${String(amountMinor)}`);
	}
	const minor = BigInt(amountMinor);
	const major = minor / MINOR_PER_MAJOR;
	const fraction = (minor % MINOR_PER_MAJOR).toString().padStart(MINOR_DIGITS, "0");
	return `${major.toString()}.${fraction}`;
}

/**
 * A gateway's decimal string as minor units ("599.00" → 59_900), or null when it is not a plain decimal amount.
 *
 * **How to use:** `decimalToMinor(answer.amount)`; treat null as an unreadable answer.
 * **Where to use:** reading amounts from gateways that answer with decimals.
 * **Design:** SRP — one conversion, total (never throws); BigInt only, and null beyond the safe-integer range.
 */
export function decimalToMinor(decimal: string): number | null {
	const match = DECIMAL_PATTERN.exec(decimal.trim());
	if (match?.groups === undefined) {
		return null;
	}
	const { major, minor } = match.groups;
	// `major` always matched (the pattern requires it); `minor` is absent for a whole amount ("599").
	const amount = BigInt(String(major)) * MINOR_PER_MAJOR + BigInt((minor ?? "").padEnd(MINOR_DIGITS, "0"));
	return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
}
