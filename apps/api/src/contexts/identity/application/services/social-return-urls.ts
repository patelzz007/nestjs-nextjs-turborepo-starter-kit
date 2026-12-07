import { APP_LINKS, SOCIAL_CALLBACK_PATH } from "@workspace/shared";

import { SocialReturnUrlInvalidError } from "../../domain/errors/identity.errors";

/** The client type of the phone app: it names its own return URL (a deep link). */
const MOBILE_CLIENT_TYPE = "mobile";

/** What the policy is built from (the validated config). */
export interface SocialReturnUrlSettings {
	/** The web, admin or merchant app's base URL for a client type (the web app for anything else). */
	readonly clientAppUrl: (clientType: string | undefined) => string;
	/** App schemes a phone sign-in may return to (`SOCIAL_SIGN_IN_MOBILE_SCHEMES`). */
	readonly mobileSchemes: readonly string[];
}

/**
 * Where a social sign-in sends the person back to. A browser app always returns to its own callback page (any return
 * URL it sends is ignored, so the API is never an open redirect); the phone names its deep link, which must use an
 * allowed app scheme and end at the callback path.
 */
export class SocialReturnUrls {
	public constructor(private readonly settings: SocialReturnUrlSettings) {}

	/** The return URL for a sign-in started by `clientType`; a phone's unacceptable deep link is refused (400). */
	public forClient(clientType: string | undefined, requested: string | undefined): string {
		if (clientType !== MOBILE_CLIENT_TYPE) {
			return `${this.settings.clientAppUrl(clientType)}${APP_LINKS.auth.socialCallback}`;
		}
		if (requested === undefined || !this.isAllowedDeepLink(requested)) {
			throw new SocialReturnUrlInvalidError();
		}
		return requested;
	}

	/** The web app's callback page: where a return that matches no attempt is shown its error. */
	public get fallback(): string {
		return `${this.settings.clientAppUrl(undefined)}${APP_LINKS.auth.socialCallback}`;
	}

	private isAllowedDeepLink(requested: string): boolean {
		if (!URL.canParse(requested)) {
			return false;
		}
		const url = new URL(requested);
		const scheme = url.protocol.slice(0, -1);
		const route = `${url.host}${url.pathname}`;
		return this.settings.mobileSchemes.includes(scheme) && url.search === "" && url.hash === "" && route.endsWith(SOCIAL_CALLBACK_PATH);
	}
}
