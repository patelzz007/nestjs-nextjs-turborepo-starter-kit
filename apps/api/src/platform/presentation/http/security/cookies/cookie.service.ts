import { Logger } from "@nestjs/common";

import { type CookieResult } from "@workspace/shared";

import type { CookieNames, ExtendedCookieOptions } from "./cookie.config";

/** The part of a reply the service writes cookies through (a FastifyReply is one). */
export interface CookieWriter {
	setCookie(name: string, value: string, options: ExtendedCookieOptions): void;
	clearCookie(name: string, options: ExtendedCookieOptions): void;
}

/**
 * Service for setting and clearing httpOnly cookies with validation.
 *
 * Cookie names are the `CookieNames` union (checked by the type system).
 * Values longer than 4096 bytes are rejected to respect browser limits.
 */
export class CookieService {
	private static readonly logger: Logger = new Logger("CookieService");

	/** Maximum cookie value length in bytes (most browsers: 4096) */
	private static readonly maxCookieValueBytes: number = 4096;

	/**
	 * Set (or clear) a cookie on the response object.
	 *
	 * @param response - Where the cookie is written (a FastifyReply)
	 * @param name - Cookie name (one of the {@link CookieNames} the app sets)
	 * @param value - Cookie value (null/undefined clears the cookie)
	 * @param options - Optional overrides for cookie options
	 *
	 * @returns A {@link CookieResult} indicating success or failure
	 */
	public static setCookie(response: CookieWriter, name: CookieNames, value: string | null | undefined, options?: Partial<ExtendedCookieOptions>): CookieResult {
		// Validate cookie value length (only for non-null values)
		if (value !== null && value !== undefined && Buffer.byteLength(value, "utf-8") > CookieService.maxCookieValueBytes) {
			const size = Buffer.byteLength(value, "utf-8");
			CookieService.logger.error(
				`REJECTED cookie "${name}": ${String(size)} bytes exceeds ${String(CookieService.maxCookieValueBytes)} byte limit. ` +
					"The JWT access token is too large for a browser cookie. Reduce the permissions in the token payload.",
			);
			return {
				success: false,
				error: new Error(`Cookie value for "${name}" exceeds ${String(CookieService.maxCookieValueBytes)} bytes (${String(size)} bytes given)`),
			};
		}

		// Secure by default: callers pass environment-aware options from
		// CookieConfigService (which relaxes `secure` outside production).
		const defaultOptions: ExtendedCookieOptions = {
			httpOnly: true,
			secure: true,
			sameSite: "lax",
			path: "/",
		};

		const mergedOptions: ExtendedCookieOptions = { ...defaultOptions, ...options };

		if (value === null || value === undefined) {
			response.clearCookie(name, mergedOptions);
		} else {
			response.setCookie(name, value, mergedOptions);
		}

		return { success: true };
	}
}
