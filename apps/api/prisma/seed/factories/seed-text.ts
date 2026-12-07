// ============================================
// prisma/seed/factories/seed-text.ts - the small text rules every factory shares
// ============================================

/** Cents in one ringgit (or dollar): money is stored as a decimal string with two places. */
const CENTS_PER_UNIT = 100;

/** Digits after the decimal point in a stored price. */
const CENTS_DIGITS = 2;

/**
 * `value` as a URL slug: lower case, `&` spelled out, every other run of non-alphanumerics one hyphen, no hyphen at
 * either end.
 *
 * **How to use:** `slugify("Tea & Toast")` → `"tea-and-toast"`.
 * **Where to use:** slugs of generated rows (products, merchants, stores).
 * **Design:** SRP — one slug rule for every factory (DRY).
 */
export function slugify(value: string): string {
	return value
		.toLowerCase()
		.replace(/&/gu, "and")
		.replace(/[^a-z0-9]+/gu, "-")
		.replace(/^-+|-+$/gu, "");
}

/**
 * `value` left-padded with zeros to `width` digits.
 *
 * **How to use:** `padIndex(7, 4)` → `"0007"`.
 * **Where to use:** SKUs, codes and numbered emails of generated rows.
 * **Design:** SRP.
 */
export function padIndex(value: number, width: number): string {
	return String(value).padStart(width, "0");
}

/**
 * Whole cents as the stored decimal string.
 *
 * **How to use:** `formatCents(1299)` → `"12.99"`.
 * **Where to use:** prices and amounts of generated rows (integer cents in, never floats).
 * **Design:** SRP — integer arithmetic only, so no float rounding reaches a price.
 */
export function formatCents(cents: number): string {
	const units = Math.floor(cents / CENTS_PER_UNIT);
	return `${String(units)}.${padIndex(cents % CENTS_PER_UNIT, CENTS_DIGITS)}`;
}
