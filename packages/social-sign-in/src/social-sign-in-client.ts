import { DomainError } from "@kit/core";
import { FacadeRuntime, forVendor, vendorHttpClientLayer, type VendorEndpoint } from "@kit/effect";
import { Layer } from "effect";
import { SecureRandom, Signature } from "effect/crypto";
import type { HttpClient } from "effect/http";

import { SOCIAL_PROVIDERS, type SocialProvider } from "./contracts/index";
import { AppleSignIn, type AppleSignInOptionsInput } from "./providers/apple";
import { FacebookSignIn, type FacebookSignInOptionsInput } from "./providers/facebook";
import { GitHubSignIn, type GitHubSignInOptionsInput } from "./providers/github";
import { GoogleSignIn, type GoogleSignInOptionsInput } from "./providers/google";
import { MicrosoftSignIn, type MicrosoftSignInOptionsInput } from "./providers/microsoft";
import type { SocialAuthorizationRequest, SocialCodeExchange, SocialProgram, SocialServices, SocialSignInProvider } from "./providers/social-sign-in-provider";
import { socialSignInFailureOf } from "./social-sign-in-errors";
import type { SocialProfile } from "./social-profile";

/** Which providers this product signs in with: each one present is configured (the kit never reads `process.env`). */
export interface SocialSignInClientOptions {
	readonly google?: GoogleSignInOptionsInput | undefined;
	readonly apple?: AppleSignInOptionsInput | undefined;
	readonly microsoft?: MicrosoftSignInOptionsInput | undefined;
	readonly github?: GitHubSignInOptionsInput | undefined;
	readonly facebook?: FacebookSignInOptionsInput | undefined;
}

/** The configured providers' own APIs, for the calls beyond sign-in (revoke, user info, token checks). */
export interface SocialSignInApis {
	readonly google: GoogleSignIn | null;
	readonly apple: AppleSignIn | null;
	readonly microsoft: MicrosoftSignIn | null;
	readonly github: GitHubSignIn | null;
	readonly facebook: FacebookSignIn | null;
}

/** Every provider names its full URLs, and each sets its own headers. */
const SOCIAL_ENDPOINT: VendorEndpoint = { baseUrl: "", headers: {} };

/**
 * A provider was asked for that this product has not configured: a wiring bug or a stale page.
 *
 * **How to use:** map it to 404 (no such sign-in option) in the product.
 * **Where to use:** thrown by {@link SocialSignInClient.provider}.
 * **Design:** Inheritance — a `DomainError` naming the provider; SRP — one failure.
 */
export class SocialProviderNotConfiguredError extends DomainError {
	public readonly code = "SOCIAL_PROVIDER_NOT_CONFIGURED";

	/**
	 * Names the provider.
	 *
	 * **How to use:** thrown by the client.
	 * **Where to use:** never by a product.
	 * **Design:** SRP — one failure.
	 */
	public constructor(public readonly provider: SocialProvider) {
		super(`Sign-in with ${provider} is not configured.`, { provider });
	}
}

/**
 * The Promise face of the kit: the configured providers, their authorization URLs, and the verified profile behind a
 * code, over one HTTP connection pool and one Web Crypto signature service. Failures reject with
 * {@link SocialSignInRejected} (the answer proves nothing) or `@kit/effect`'s `VendorCallFailure` (the call failed).
 *
 * **How to use:** `const social = new SocialSignInClient({ google: { clientId, clientSecret } });`
 * `social.authorizationUrl("GOOGLE", { redirectUri, state, codeChallenge, nonce })`, later
 * `await social.profile("GOOGLE", { code, codeVerifier, redirectUri, nonce })`; `await social.dispose()` on shutdown.
 * Pass a transport (`scriptedHttpClient(…).layer`) to replace Node's undici client.
 * **Where to use:** the product's social sign-in commands (a Nest provider).
 * **Design:** Facade — one entry over five providers; Strategy — each provider is a {@link SocialSignInProvider};
 * DIP — the transport is injectable; Encapsulation — the runtime is private.
 */
export class SocialSignInClient {
	/** The configured providers' own APIs. */
	public readonly apis: SocialSignInApis;
	private readonly _providers: ReadonlyMap<SocialProvider, SocialSignInProvider>;
	private readonly _runtime: FacadeRuntime<SocialServices>;

	/**
	 * Validates each configured provider's options and builds the runtime.
	 *
	 * **How to use:** `new SocialSignInClient(options)` or `new SocialSignInClient(options, transport)`.
	 * **Where to use:** once per process.
	 * **Design:** DIP — the transport defaults to the production client and can be replaced.
	 */
	public constructor(options: SocialSignInClientOptions, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		this.apis = {
			google: options.google === undefined ? null : new GoogleSignIn(options.google),
			apple: options.apple === undefined ? null : new AppleSignIn(options.apple),
			microsoft: options.microsoft === undefined ? null : new MicrosoftSignIn(options.microsoft),
			github: options.github === undefined ? null : new GitHubSignIn(options.github),
			facebook: options.facebook === undefined ? null : new FacebookSignIn(options.facebook),
		};
		const candidates: readonly (SocialSignInProvider | null)[] = [this.apis.google, this.apis.apple, this.apis.microsoft, this.apis.github, this.apis.facebook];
		const providers: SocialSignInProvider[] = candidates.filter((provider: SocialSignInProvider | null): provider is SocialSignInProvider => provider !== null);
		this._providers = new Map(providers.map((provider: SocialSignInProvider): readonly [SocialProvider, SocialSignInProvider] => [provider.provider, provider]));
		const http = transport === null ? vendorHttpClientLayer(SOCIAL_ENDPOINT) : forVendor(transport, SOCIAL_ENDPOINT);
		this._runtime = new FacadeRuntime(Layer.merge(http, Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto))));
	}

	/**
	 * The configured providers, in the order sign-in pages show them.
	 *
	 * **How to use:** `social.configured`.
	 * **Where to use:** the endpoint that tells pages which buttons to draw.
	 * **Design:** Encapsulation — read-only.
	 */
	public get configured(): readonly SocialProvider[] {
		return SOCIAL_PROVIDERS.filter((provider: SocialProvider): boolean => this._providers.has(provider));
	}

	/**
	 * One configured provider; throws {@link SocialProviderNotConfiguredError} otherwise.
	 *
	 * **How to use:** `social.provider("APPLE").returnsByFormPost`.
	 * **Where to use:** the product's commands.
	 * **Design:** SRP — the one lookup with its refusal.
	 */
	public provider(provider: SocialProvider): SocialSignInProvider {
		const found = this._providers.get(provider);
		if (found === undefined) {
			throw new SocialProviderNotConfiguredError(provider);
		}
		return found;
	}

	/**
	 * The URL that sends the person to `provider`.
	 *
	 * **How to use:** `social.authorizationUrl("GITHUB", { redirectUri, state, codeChallenge, nonce })`.
	 * **Where to use:** starting a sign-in.
	 * **Design:** Facade — delegates to the provider.
	 */
	public authorizationUrl(provider: SocialProvider, request: SocialAuthorizationRequest): string {
		return this.provider(provider).authorizationUrl(request);
	}

	/**
	 * The verified person behind a code.
	 *
	 * **How to use:** `await social.profile("GOOGLE", { code, codeVerifier, redirectUri, nonce })`.
	 * **Where to use:** completing a sign-in or a link.
	 * **Design:** Facade — runs the provider's program and maps its failure.
	 */
	public profile(provider: SocialProvider, exchange: SocialCodeExchange): Promise<SocialProfile> {
		return this.run(this.provider(provider).profileFor(exchange));
	}

	/**
	 * Runs any provider program (the calls beyond sign-in).
	 *
	 * **How to use:** `const { google } = social.apis; if (google !== null) await social.run(google.revokeToken(token));`.
	 * **Where to use:** unlinking, support tooling.
	 * **Design:** SRP — the one Promise bridge with the kit's failure mapping.
	 */
	public run<TValue>(program: SocialProgram<TValue>): Promise<TValue> {
		return this._runtime.run(program, socialSignInFailureOf);
	}

	/**
	 * Releases the HTTP connection pool; later runs fail.
	 *
	 * **How to use:** `await social.dispose()`.
	 * **Where to use:** application shutdown and the end of a test.
	 * **Design:** Encapsulation — the only way to reach the runtime's lifecycle.
	 */
	public dispose(): Promise<void> {
		return this._runtime.dispose();
	}
}
