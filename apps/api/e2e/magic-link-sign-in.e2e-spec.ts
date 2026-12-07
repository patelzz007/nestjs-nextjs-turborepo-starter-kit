import { randomUUID } from "node:crypto";

import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { MAX_MAGIC_LINK_CODE_ATTEMPTS, type MagicLinkIssuer, type MagicLinkSecrets } from "@kit/magic-link";
import { API_VERSION_PREFIX } from "@workspace/shared";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { getApiConfig } from "../src/config/api-config";
import { MAGIC_LINK_ISSUER } from "../src/contexts/identity/application/ports/identity.tokens";
import { createE2eApp, mutationHeaders, uniqueClientIp, type InjectResponse } from "./e2e-helpers";

/**
 * Magic-link sign-in (@kit/magic-link) against the real database: the link signs in once (compare-and-set on
 * `usedAt IS NULL` — of two requests presenting it, exactly one gets a session), its code signs in on another device,
 * wrong codes are counted until the link is spent, and an unknown email answers exactly as a known one.
 */
const HTTP_CREATED = 201;
const HTTP_UNAUTHORIZED = 401;
const PASSWORD = "Magic-link-e2e-1A!";

const SessionAnswerSchema = z.object({ data: z.object({ user: z.object({ email: z.string() }) }) });
const RequestAnswerSchema = z.object({ data: z.object({ message: z.string() }) });
const SignInMethodRowsSchema = z.array(z.object({ signInMethod: z.string() }));
const CountRowsSchema = z.array(z.object({ count: z.number() }));

/** The secrets the issuer made for the last request (what the email carried). */
const MagicLinkSecretsSchema = z.object({ token: z.string(), code: z.string(), tokenDigest: z.string(), codeHash: z.string() });

describe("Magic-link sign-in (e2e)", () => {
	let app: NestFastifyApplication;
	let issuer: MagicLinkIssuer;
	/** The database owner's connection: the test's own checks read past row-level security (the app's client cannot). */
	let pool: Pool;

	beforeAll(async () => {
		app = await createE2eApp();
		issuer = app.get<MagicLinkIssuer>(MAGIC_LINK_ISSUER);
		pool = new Pool({ connectionString: getApiConfig().database.url });
	});

	afterAll(async () => {
		await pool.end();
		await app.close();
	});

	/** How many magic links are stored: all of them, or one account's. */
	async function linkCount(email?: string): Promise<number> {
		const result =
			email === undefined
				? await pool.query(`SELECT count(*)::int AS "count" FROM public."MagicLinkToken"`)
				: await pool.query(`SELECT count(*)::int AS "count" FROM public."MagicLinkToken" t JOIN public."User" u ON u.id = t."userId" WHERE u.email = $1`, [email]);
		const [row] = CountRowsSchema.parse(result.rows);
		return row?.count ?? 0;
	}

	function post(path: string, payload: object): Promise<InjectResponse> {
		return app.inject({ method: "POST", url: `${API_VERSION_PREFIX}/auth/${path}`, headers: mutationHeaders({ "x-forwarded-for": uniqueClientIp() }), payload });
	}

	async function signUp(): Promise<string> {
		const email = `magic-link-${randomUUID()}@example.com`;
		const signup = await post("signup", { email, password: PASSWORD, fullName: "Magic Link E2E" });
		expect(signup.statusCode, signup.body).toBe(HTTP_CREATED);
		return email;
	}

	/** Asks for a link and returns the secrets the email carried (the issuer made them; the email is not read). */
	async function requestLink(email: string): Promise<MagicLinkSecrets> {
		const secrets = vi.spyOn(issuer, "secrets");
		const response = await post("magic-link", { email });
		const issued: MagicLinkSecrets = MagicLinkSecretsSchema.parse(await secrets.mock.results.at(-1)?.value);
		secrets.mockRestore();
		expect(response.statusCode, response.body).toBe(HTTP_CREATED);
		return issued;
	}

	it("signs in once with the link's token: of two requests presenting it, exactly one gets a session", async () => {
		const email = await signUp();
		const { token } = await requestLink(email);

		const results = await Promise.all([post("magic-link/redeem", { token }), post("magic-link/redeem", { token })]);
		const statuses = results.map((response: InjectResponse): number => response.statusCode).sort();
		expect(statuses).toEqual([HTTP_CREATED, HTTP_UNAUTHORIZED]);
		const signedIn = results.find((response: InjectResponse): boolean => response.statusCode === HTTP_CREATED);
		expect(SessionAnswerSchema.parse(signedIn?.json()).data.user.email).toBe(email);

		const session = await pool.query(
			`SELECT rt."signInMethod" FROM public."RefreshToken" rt JOIN public."User" u ON u.id = rt."userId" WHERE u.email = $1 ORDER BY rt."createdAt" DESC LIMIT 1`,
			[email],
		);
		expect(SignInMethodRowsSchema.parse(session.rows)).toEqual([{ signInMethod: "MAGIC_LINK" }]);
	});

	it("signs in with the code, and a newer link makes the older one useless", async () => {
		const email = await signUp();
		const first = await requestLink(email);
		const second = await requestLink(email);

		expect((await post("magic-link/redeem", { token: first.token })).statusCode).toBe(HTTP_UNAUTHORIZED);
		const signedIn = await post("magic-link/redeem-code", { email, code: second.code });
		expect(signedIn.statusCode, signedIn.body).toBe(HTTP_CREATED);
	});

	it("counts wrong codes until the link is spent, after which even the right code is refused", async () => {
		const email = await signUp();
		const { code } = await requestLink(email);
		const wrong = code === "000000" ? "111111" : "000000";

		for (let attempt = 0; attempt < MAX_MAGIC_LINK_CODE_ATTEMPTS; attempt += 1) {
			expect((await post("magic-link/redeem-code", { email, code: wrong })).statusCode).toBe(HTTP_UNAUTHORIZED);
		}

		expect((await post("magic-link/redeem-code", { email, code })).statusCode).toBe(HTTP_UNAUTHORIZED);
	});

	it("answers an unknown email exactly as a known one, storing nothing", async () => {
		const known = await signUp();
		const unknown = `nobody-${randomUUID()}@example.com`;

		const before = await linkCount();

		const [knownAnswer, unknownAnswer] = await Promise.all([post("magic-link", { email: known }), post("magic-link", { email: unknown })]);

		// The same status and the same body (`meta` is per request: its correlation id and time differ by design).
		expect(unknownAnswer.statusCode).toBe(knownAnswer.statusCode);
		expect(RequestAnswerSchema.parse(unknownAnswer.json()).data).toEqual(RequestAnswerSchema.parse(knownAnswer.json()).data);
		// Exactly one link was stored, and it is the known account's: the unknown email stored nothing.
		expect(await linkCount()).toBe(before + 1);
		expect(await linkCount(known)).toBe(1);
	});
});
