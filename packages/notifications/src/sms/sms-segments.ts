// ============================================
// sms-segments.ts — what an SMS costs, and where it may go
// ============================================
// GSM-7 holds 160 characters in one segment (153 per segment when split); any character outside it
// turns the whole message into UCS-2: 70, then 67. A product's catalogue test can fail a notification
// type whose rendering needs more segments than it declares.

const GSM7_BASIC = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
/** Extension characters cost two septets (escape + character). */
const GSM7_EXTENSION = "^{}\\[~]|€\f";
const GSM7_SINGLE = 160;
const GSM7_MULTI = 153;
const UCS2_SINGLE = 70;
const UCS2_MULTI = 67;
/** Units an extension character (GSM-7) or an astral-plane character (UCS-2, a surrogate pair) takes. */
const DOUBLE_UNIT = 2;
/** Units every other character takes. */
const SINGLE_UNIT = 1;

/** The encoding an SMS is sent in, its length in that encoding's units, and the segments it is billed as. */
export interface SmsSegmentCount {
	readonly encoding: "GSM-7" | "UCS-2";
	readonly units: number;
	readonly segments: number;
}

/**
 * The encoding, units and billed segments of `text`.
 *
 * **Design:** pure function over the GSM 03.38 alphabet; no provider call.
 *
 * **How to use:** `countSmsSegments(rendering.text).segments <= type.maxSmsSegments`.
 *
 * **Where to use:** in a catalogue test (a type must fit its declared cost) and an admin preview.
 */
export function countSmsSegments(text: string): SmsSegmentCount {
	const characters = Array.from(text);
	const isGsm7 = characters.every((character: string): boolean => GSM7_BASIC.includes(character) || GSM7_EXTENSION.includes(character));
	if (isGsm7) {
		const units = characters.reduce((total: number, character: string): number => total + (GSM7_EXTENSION.includes(character) ? DOUBLE_UNIT : SINGLE_UNIT), 0);
		return { encoding: "GSM-7", units, segments: units <= GSM7_SINGLE ? 1 : Math.ceil(units / GSM7_MULTI) };
	}
	const units = characters.reduce((total: number, character: string): number => total + (character.length > SINGLE_UNIT ? DOUBLE_UNIT : SINGLE_UNIT), 0);
	return { encoding: "UCS-2", units, segments: units <= UCS2_SINGLE ? 1 : Math.ceil(units / UCS2_MULTI) };
}

/**
 * Whether an E.164 number (`+60123456789`) has one of the allowed country calling codes (`["60", "65"]`).
 *
 * **Design:** pure allow-list predicate — SMS pumping fraud targets premium ranges abroad, so a product lists
 * where it really sends.
 *
 * **How to use:** `if (!isAllowedSmsCountry(phone, settings.smsAllowedCountries)) suppress("country-not-allowed")`.
 *
 * **Where to use:** before every SMS is queued, after the number is known to be verified.
 */
export function isAllowedSmsCountry(e164Phone: string, allowedCallingCodes: readonly string[]): boolean {
	return allowedCallingCodes.some((code: string): boolean => e164Phone.startsWith(`+${code}`));
}
