import { randomUUID } from "node:crypto";

import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { TestingModuleBuilder } from "@nestjs/testing";
import type { SocialProfile, SocialProvider } from "@kit/social-sign-in";
import { API_VERSION_PREFIX } from "@workspace/shared";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { getApiConfig } from "../src/config/api-config";
import { SOCIAL_SIGN_IN } from "../src/contexts/identity/application/ports/identity.tokens";
import type { SocialAuthorizationParams, SocialCodeParams, SocialSignInPort } from "../src/contexts/identity/application/ports/social-sign-in.port";
import { createE2eApp, extractCookie, markSeedUserEmailVerified, mutationHeaders, uniqueClientIp, type InjectResponse } from "./e2e-helpers";

/**
 * Social sign-in (@kit/social-sign-in) against the real database and HTTP stack: start → the provider's redirect →
 * complete, linking from the account page, the one-shot compare-and-set, and the partial unique index on live
 * identities. The provider itself is replaced (TEST-ONLY) by {@link ScriptedProvider}: no provider API is ever called;
 * the kit's own tests verify real tokens against scripted HTTP.
 */
const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_SEE_OTHER = 303;
const HTTP_UNAUTHORIZED = 401;
const HTTP_CONFLICT = 409;
const PASSWORD = "Social-sign-in-e2e-1A!";

const StartSchema = z.object({ data: z.object({ authorizationUrl: z.url(), binding: z.string() }) });
const SessionSchema = z.object({ data: z.object({ user: z.object({ email: z.string() }) }) });
const SignInMethodRowsSchema = z.array(z.object({ signInMethod: z.string() }));
const CountRowsSchema = z.array(z.object({ count: z.number() }));
const IdentitiesSchema = z.object({ data: z.object({ identities: z.array(z.object({ id: z.uuid(), provider: z.string() })) }) });

/** The provider (TEST-ONLY): answers the profile scripted for each code. */
class ScriptedProvider implements SocialSignInPort {
	public readonly profiles = new Map<string, SocialProfile>();

	public configuredProviders(): readonly SocialProvider[] {
		return ["GOOGLE", "APPLE"];
	}

	public authorizationUrl(provider: SocialProvider, params: SocialAuthorizationParams): string {
		return `https://idp.test/${provider}?state=${params.state}`;
	}

	public profile(_provider: SocialProvider, params: SocialCodeParams): Promise<SocialProfile | null> {
		return Promise.resolve(this.profiles.get(params.code) ?? null);
	}
}

describe("Social sign-in (e2e)", () => {
	let app: NestFastifyApplication;
	let pool: Pool;
	const provider = new ScriptedProvider();

	beforeAll(async () => {
		app = await createE2eApp((builder: TestingModuleBuilder): TestingModuleBuilder => builder.overrideProvider(SOCIAL_SIGN_IN).useValue(provider));
		pool = new Pool({ connectionString: getApiConfig().database.url });
	});

	afterAll(async () => {
		await pool.end();
		await app.close();
	});

	function post(path: string, payload: object, headers: Record<string, string> = {}): Promise<InjectResponse> {
		return app.inject({ method: "POST", url: `${API_VERSION_PREFIX}/auth/${path}`, headers: mutationHeaders({ "x-forwarded-for": uniqueClientIp(), ...headers }), payload });
	}

	/** A new account and its session cookie; `verified` confirms its email first (an unverified account's session is restricted). */
	async function signUp(verified = false): Promise<{ readonly email: string; readonly cookie: string }> {
		const email = `social-${randomUUID()}@example.com`;
		const signup = await post("signup", { email, password: PASSWORD, fullName: "Social E2E" });
		expect(signup.statusCode, signup.body).toBe(HTTP_CREATED);
		if (verified) {
			await markSeedUserEmailVerified(pool, email);
		}
		const login = await post("login", { email, password: PASSWORD });
		const accessToken = extractCookie(login.headers["set-cookie"], "accessToken");
		return { email, cookie: `accessToken=${accessToken ?? ""}` };
	}

	/** Starts a sign-in (or a link with `cookie`) and follows the provider's redirect back; the state, the binding and where it went. */
	async function startAndReturn(
		path: "social/start" | "social/link/start",
		code: string,
		cookie?: string,
	): Promise<{ readonly state: string; readonly binding: string; readonly location: string }> {
		const started = await post(path, { provider: "GOOGLE" }, cookie === undefined ? {} : { cookie });
		expect(started.statusCode, started.body).toBe(HTTP_CREATED);
		const { authorizationUrl, binding } = StartSchema.parse(started.json()).data;
		const state = new URL(authorizationUrl).searchParams.get("state") ?? "";
		const back = await app.inject({ method: "GET", url: `${API_VERSION_PREFIX}/auth/social/return?state=${state}&code=${code}&scope=openid` });
		expect(back.statusCode).toBe(HTTP_SEE_OTHER);
		return { state, binding, location: String(back.headers.location) };
	}

	it("signs in through the provider: the redirect returns to the web app, and an unverified account is not linked automatically", async () => {
		const { email } = await signUp();
		provider.profiles.set("code-a", { provider: "GOOGLE", subject: `g-${randomUUID()}`, email, emailVerified: true, name: "Social E2E", pictureUrl: null });

		const first = await startAndReturn("social/start", "code-a");
		expect(first.location).toMatch(/\/auth\/social\/callback\?state=[0-9a-f]{64}&code=code-a$/u);
		const refused = await post("social/complete", { state: first.state, code: "code-a", binding: first.binding });
		expect(refused.statusCode, refused.body).toBe(HTTP_UNAUTHORIZED);
		expect(refused.body).toContain("security settings");

		await markSeedUserEmailVerified(pool, email);
		const second = await startAndReturn("social/start", "code-a");
		const results = await Promise.all([
			post("social/complete", { state: second.state, code: "code-a", binding: second.binding }),
			post("social/complete", { state: second.state, code: "code-a", binding: second.binding }),
		]);
		expect(results.map((response: InjectResponse): number => response.statusCode).sort()).toEqual([HTTP_CREATED, HTTP_UNAUTHORIZED]);
		const signedIn = results.find((response: InjectResponse): boolean => response.statusCode === HTTP_CREATED);
		expect(SessionSchema.parse(signedIn?.json()).data.user.email).toBe(email);

		// Read as the database owner (the test's own checks are not the app's tenant-scoped queries).
		const session = await pool.query(
			`SELECT rt."signInMethod" FROM public."RefreshToken" rt JOIN public."User" u ON u.id = rt."userId" WHERE u.email = $1 ORDER BY rt."createdAt" DESC LIMIT 1`,
			[email],
		);
		expect(SignInMethodRowsSchema.parse(session.rows)).toEqual([{ signInMethod: "SOCIAL" }]);
		const identities = await pool.query(
			`SELECT count(*)::int AS "count" FROM public."SocialIdentity" si JOIN public."User" u ON u.id = si."userId" WHERE u.email = $1 AND si."isDeleted" = false`,
			[email],
		);
		expect(CountRowsSchema.parse(identities.rows)).toEqual([{ count: 1 }]);
	});

	it("links from the account page, refuses the same provider account twice, and unlinks", async () => {
		const owner = await signUp(true);
		const other = await signUp(true);
		const subject = `g-${randomUUID()}`;
		provider.profiles.set("code-link", { provider: "GOOGLE", subject, email: "someone@gmail.com", emailVerified: false, name: null, pictureUrl: null });

		const link = await startAndReturn("social/link/start", "code-link", owner.cookie);
		const linked = await post("social/link/complete", { state: link.state, code: "code-link", binding: link.binding }, { cookie: owner.cookie });
		expect(linked.statusCode, linked.body).toBe(HTTP_CREATED);

		const again = await startAndReturn("social/link/start", "code-link", other.cookie);
		const conflict = await post("social/link/complete", { state: again.state, code: "code-link", binding: again.binding }, { cookie: other.cookie });
		expect(conflict.statusCode, conflict.body).toBe(HTTP_CONFLICT);

		const listed = await app.inject({ method: "GET", url: `${API_VERSION_PREFIX}/auth/social/identities`, headers: { cookie: owner.cookie } });
		const [identity] = IdentitiesSchema.parse(listed.json()).data.identities;
		expect(identity?.provider).toBe("GOOGLE");
		const unlinked = await app.inject({
			method: "DELETE",
			url: `${API_VERSION_PREFIX}/auth/social/identities/${identity?.id ?? ""}`,
			headers: mutationHeaders({ cookie: owner.cookie, "x-forwarded-for": uniqueClientIp() }),
		});
		expect(unlinked.statusCode, unlinked.body).toBe(HTTP_OK);
		const relinked = await startAndReturn("social/link/start", "code-link", other.cookie);
		const freed = await post("social/link/complete", { state: relinked.state, code: "code-link", binding: relinked.binding }, { cookie: other.cookie });
		expect(freed.statusCode, freed.body).toBe(HTTP_CREATED);
	});

	it("takes Apple's form post, and sends an unknown state to the web app's callback page", async () => {
		const started = await post("social/start", { provider: "APPLE" });
		const { authorizationUrl } = StartSchema.parse(started.json()).data;
		const state = new URL(authorizationUrl).searchParams.get("state") ?? "";

		const posted = await app.inject({
			method: "POST",
			url: `${API_VERSION_PREFIX}/auth/social/return`,
			headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://appleid.apple.com" },
			payload: `state=${state}&code=apple-code&user=%7B%7D`,
		});
		expect(posted.statusCode, posted.body).toBe(HTTP_SEE_OTHER);
		expect(String(posted.headers.location)).toContain(`state=${state}&code=apple-code`);

		const unknown = await app.inject({ method: "GET", url: `${API_VERSION_PREFIX}/auth/social/return?state=${"f".repeat(64)}&code=x` });
		expect(String(unknown.headers.location)).toMatch(/\/auth\/social\/callback\?error=expired$/u);
	});
});
