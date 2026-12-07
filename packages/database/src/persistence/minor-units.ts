import { isNumberPrimitive } from "@kit/core/contracts";

/**
 * A money amount read from a 64-bit column exceeds what JSON can carry exactly (Number.MAX_SAFE_INTEGER).
 *
 * **How to use:** let it surface as a 500 — a silently rounded amount would be worse.
 * **Where to use:** thrown by {@link minorUnitsToNumber}.
 * **Design:** a typed error (fail loudly, never round money).
 */
export class MinorUnitsOverflowError extends Error {
	/**
	 * Names the amount that does not fit.
	 *
	 * **How to use:** thrown by {@link minorUnitsToNumber}; never constructed by callers.
	 * **Where to use:** money conversion only.
	 * **Design:** typed error constructor.
	 */
	public constructor(value: bigint) {
		super(`Amount ${value.toString()} (minor units) exceeds the largest safe JSON integer`);
		this.name = "MinorUnitsOverflowError";
	}
}

/**
 * A `BIGINT` minor-unit amount (a bill, or a sum of bills) as a JSON-safe
 * number. Totals are stored 64-bit so sums never overflow the database; the
 * API carries them as plain integers (≤ 2^53 − 1 sen ≈ RM 90 trillion), and an
 * amount beyond that fails loudly instead of being silently rounded.
 *
 * **How to use:** `totalMinor: minorUnitsToNumber(row._sum.billTotalMinor ?? 0n)`.
 * **Where to use:** mapping a BIGINT money column into an API response.
 * **Design:** pure function with an overflow guard.
 */
export function minorUnitsToNumber(value: bigint | number): number {
	if (isNumberPrimitive(value)) {
		return value;
	}
	if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
		throw new MinorUnitsOverflowError(value);
	}
	return Number(value);
}
