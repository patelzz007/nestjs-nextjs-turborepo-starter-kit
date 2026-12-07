import { VendorCallOptionsSchema } from "@kit/effect";
import { Effect } from "effect";
import type { Signature } from "effect/crypto";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";

import type { SocialSignInError, SocialTokenRejectedError } from "../social-sign-in-errors";
import type { SocialProfile } from "../social-profile";
import { authorizationUrlOf, type SocialProgram } from "./social-sign-in-provider";
import type { IdTokenClaims } from "./id-token-verifier";
import { OidcSignInApi } from "./oidc-sign-in-api";
import { parsedAs } from "./provider-programs";

// Microsoft identity platform v2.0 (https://learn.microsoft.com/entra/identity-platform/v2-protocols-oidc, read
// 2026-12-04): OpenID Connect with PKCE, RS256 ID tokens. With the multi-tenant authorities (`common`,
// `organizations`, `consumers`) the issuer is `https://login.microsoftonline.com/{tid}/v2.0` for the token's own tenant,
// so it is checked against the token's `tid` rather than one fixed value. The `email` claim is not verified by
// Microsoft; only the optional `xms_edov` claim (the email domain's owner verified it) makes it trustworthy.

export const MICROSOFT_LOGIN_BASE_URL = "https://login.microsoftonline.com";
export const MICROSOFT_USERINFO_URL = "https://graph.microsoft.com/oidc/userinfo";

/** The authorities that admit accounts from any tenant (the issuer then varies with the token's tenant). */
const MULTI_TENANT_AUTHORITIES: ReadonlySet<string> = new Set(["common", "organizations", "consumers"]);

/** The app registered in Microsoft Entra, and the authority: a tenant id, or `common`, `organizations`, `consumers`. */
export const MicrosoftSignInOptionsSchema = VendorCallOptionsSchema.extend({
	clientId: z.string().min(1),
	clientSecret: z.string().min(1),
	tenant: z.string().min(1).default("common"),
});
export type MicrosoftSignInOptionsInput = z.input<typeof MicrosoftSignInOptionsSchema>;

/** The ID token claims the kit reads (`sub` is pairwise: stable per person and app). */
export const MicrosoftIdTokenClaimsSchema = z.object({
	sub: z.string().min(1),
	iss: z.string(),
	tid: z.string().min(1),
	oid: z.string().optional(),
	email: z.string().optional(),
	preferred_username: z.string().optional(),
	name: z.string().optional(),
	/** "Email domain owner verified": present and `true` only when the email can be trusted. */
	xms_edov: z.boolean().optional(),
});

/** The UserInfo answer of Microsoft Graph's OpenID endpoint. */
export const MicrosoftUserInfoSchema = z.object({
	sub: z.string().min(1),
	name: z.string().optional(),
	given_name: z.string().optional(),
	family_name: z.string().optional(),
	email: z.string().optional(),
	picture: z.string().optional(),
});
export type MicrosoftUserInfo = z.infer<typeof MicrosoftUserInfoSchema>;

/**
 * The OpenID endpoint of one authority.
 *
 * **Design:** SRP — one URL rule (DRY across the three endpoints).
 */
function authorityUrl(tenant: string, path: string): string {
	return `${MICROSOFT_LOGIN_BASE_URL}/${encodeURIComponent(tenant)}/${path}`;
}

/**
 * Sign in with Microsoft (work, school and personal accounts): OpenID Connect with PKCE, plus UserInfo, refresh and
 * the sign-out URL.
 *
 * **How to use:** `new SocialSignInClient({ microsoft: { clientId, clientSecret, tenant: "common" } })`.
 * **Where to use:** the product's social sign-in.
 * **Design:** Inheritance — the flow comes from {@link OidcSignInApi}; the issuer rule overrides its hook (Template
 * Method); SRP — Microsoft's endpoints, credentials and claims only.
 */
export class MicrosoftSignIn extends OidcSignInApi {
	public readonly provider = "MICROSOFT";
	private readonly _clientSecret: string;
	private readonly _tenant: string;

	/**
	 * Validates the options and names the authority's endpoints.
	 *
	 * **How to use:** `new MicrosoftSignIn({ clientId, clientSecret, tenant })`.
	 * **Where to use:** {@link SocialSignInClient} builds it.
	 * **Design:** SRP — configuration only.
	 */
	public constructor(input: MicrosoftSignInOptionsInput) {
		const options = MicrosoftSignInOptionsSchema.parse(input);
		super("microsoft", options, options.clientId, {
			authorizationUrl: authorityUrl(options.tenant, "oauth2/v2.0/authorize"),
			tokenUrl: authorityUrl(options.tenant, "oauth2/v2.0/token"),
			jwksUrl: authorityUrl(options.tenant, "discovery/v2.0/keys"),
			issuer: null,
			algorithms: ["RS256"],
			scope: "openid email profile",
		});
		this._clientSecret = options.clientSecret;
		this._tenant = options.tenant;
	}

	/**
	 * The person's profile from Microsoft Graph's UserInfo endpoint.
	 *
	 * **How to use:** `yield* microsoft.userInfo(accessToken)`.
	 * **Where to use:** refreshing a profile with a stored access token.
	 * **Design:** SRP — shapes one request.
	 */
	public userInfo(accessToken: string): SocialProgram<MicrosoftUserInfo> {
		return this.json("userInfo", HttpClientRequest.bearerToken(HttpClientRequest.get(MICROSOFT_USERINFO_URL), accessToken), MicrosoftUserInfoSchema);
	}

	/**
	 * The URL that signs the person out of Microsoft too, then returns to `postLogoutRedirectUri`.
	 *
	 * **How to use:** redirect the browser to `microsoft.signOutUrl(appUrl)`.
	 * **Where to use:** a product that wants a full single sign-out (most only end their own session).
	 * **Design:** SRP — one URL.
	 */
	public signOutUrl(postLogoutRedirectUri: string): string {
		return authorizationUrlOf(authorityUrl(this._tenant, "oauth2/v2.0/logout"), { post_logout_redirect_uri: postLogoutRedirectUri });
	}

	/**
	 * Always show the account picker (people often hold a work and a personal account).
	 *
	 * **How to use:** called by {@link OidcSignInApi.authorizationUrl}; never directly.
	 * **Where to use:** building Microsoft's authorization URL.
	 * **Design:** Template Method hook.
	 */
	protected override extraAuthorizationParameters(): Readonly<Record<string, string | undefined>> {
		return { prompt: "select_account", response_mode: "query" };
	}

	/**
	 * The issuer must be the token's own tenant's; with a fixed tenant, that tenant only.
	 *
	 * **How to use:** called by {@link OidcSignInApi.verifyIdToken}; never directly.
	 * **Where to use:** after the signature, audience and lifetime are checked.
	 * **Design:** Template Method hook (the `{tenantid}` issuer template).
	 */
	protected override issuerProblem(claims: IdTokenClaims): string | null {
		const parsed = MicrosoftIdTokenClaimsSchema.safeParse(claims);
		if (!parsed.success) {
			return "the token has no tenant or issuer";
		}
		const { iss, tid } = parsed.data;
		if (iss !== authorityUrl(tid, "v2.0")) {
			return `the issuer ${iss} is not the token's tenant's`;
		}
		return MULTI_TENANT_AUTHORITIES.has(this._tenant) || tid === this._tenant ? null : `the tenant ${tid} is not ${this._tenant}`;
	}

	/**
	 * The client secret, sent in the form body.
	 *
	 * **How to use:** called by the inherited token requests; never directly.
	 * **Where to use:** the code exchange and the refresh.
	 * **Design:** Template Method hook.
	 */
	protected clientCredentials(): Effect.Effect<Readonly<Record<string, string>>, SocialSignInError, Signature.Signature> {
		return Effect.succeed({ client_id: this.clientId, client_secret: this._clientSecret });
	}

	/**
	 * Microsoft's claims as a profile: the email is verified only with `xms_edov`.
	 *
	 * **How to use:** called by {@link OidcSignInApi.profileFor}; never directly.
	 * **Where to use:** after the ID token is verified.
	 * **Design:** Template Method hook.
	 */
	protected profileOf(claims: IdTokenClaims): Effect.Effect<SocialProfile, SocialTokenRejectedError> {
		return Effect.map(
			parsedAs("microsoft", MicrosoftIdTokenClaimsSchema, claims, "CLAIMS_INVALID"),
			(microsoft: z.infer<typeof MicrosoftIdTokenClaimsSchema>): SocialProfile => {
				const email = microsoft.email ?? null;
				return {
					provider: "MICROSOFT",
					subject: microsoft.sub,
					email,
					emailVerified: email !== null && microsoft.xms_edov === true,
					name: microsoft.name ?? null,
					pictureUrl: null,
				};
			},
		);
	}
}
