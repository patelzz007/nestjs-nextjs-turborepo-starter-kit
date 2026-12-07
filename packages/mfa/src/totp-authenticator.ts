import { generateSecret, generateURI, verifySync } from "otplib";

/** RFC 6238 period, in seconds. */
export const TOTP_PERIOD_SECONDS = 30;
/** Clock skew allowed between the server and the authenticator app: one period either way. */
export const TOTP_EPOCH_TOLERANCE_SECONDS = 30;
const MS_PER_SECOND = 1_000;

/** A TOTP check: valid with the time step the code belongs to (store it to refuse a replay), or not. */
export type TotpVerification = { readonly valid: true; readonly timeStep: number } | { readonly valid: false };

/**
 * Time-based one-time passwords (RFC 6238) over `otplib`: secrets, the enrolment URI, and verification with a
 * one-period skew allowance and replay protection.
 *
 * **How to use:** `const secret = totp.generateSecret(); const uri = totp.keyUri({ issuer, label, secret });` to
 * enrol; `totp.verify(code, secret, lastUsedTimeStep)` to sign in, then store the answer's `timeStep`.
 * **Where to use:** two-factor sign-in and step-up checks.
 * **Design:** SRP — TOTP only (backup codes are {@link BackupCodeGenerator}); DIP — the clock is injected; Adapter
 * over `otplib`, whose types never leave the class.
 */
export class TotpAuthenticator {
	/**
	 * Keeps the clock.
	 *
	 * **How to use:** `new TotpAuthenticator()`, or `new TotpAuthenticator(() => fixedMs)` in tests.
	 * **Where to use:** once per process.
	 * **Design:** DIP — `Date.now` by default.
	 */
	public constructor(private readonly _now: () => number = Date.now) {}

	/**
	 * A fresh base32 secret (160 bits).
	 *
	 * **How to use:** `totp.generateSecret()`; encrypt it before storing.
	 * **Where to use:** starting an enrolment.
	 * **Design:** Adapter — `otplib`'s generator.
	 */
	public generateSecret(): string {
		return generateSecret();
	}

	/**
	 * The `otpauth://totp/...` URI an authenticator app enrols from (shown as a QR code).
	 *
	 * **How to use:** `totp.keyUri({ issuer: "Acme", label: "sam@example.com", secret })`.
	 * **Where to use:** the enrolment screen.
	 * **Design:** Adapter — `otplib`'s URI builder.
	 */
	public keyUri(input: { readonly issuer: string; readonly label: string; readonly secret: string }): string {
		return generateURI({ issuer: input.issuer, label: input.label, secret: input.secret });
	}

	/**
	 * Checks a code against a secret at the current time, ±1 period; with `afterTimeStep`, a code of that step or an
	 * earlier one is refused (a replayed code).
	 *
	 * **How to use:** `const result = totp.verify(code, secret, enrollment.lastTimeStep);`.
	 * **Where to use:** every TOTP sign-in or step-up.
	 * **Design:** SRP — one check; the time step of a valid code is answered so the caller can record it.
	 */
	public verify(token: string, secret: string, afterTimeStep: number | null): TotpVerification {
		const epoch = Math.floor(this._now() / MS_PER_SECOND);
		const verification = verifySync({
			token,
			secret,
			epoch,
			epochTolerance: TOTP_EPOCH_TOLERANCE_SECONDS,
			// Replay protection only applies once a step has been consumed.
			...(afterTimeStep === null ? {} : { afterTimeStep }),
		});
		if (!verification.valid) {
			return { valid: false };
		}
		return { valid: true, timeStep: Math.floor(epoch / TOTP_PERIOD_SECONDS) + verification.delta };
	}
}
