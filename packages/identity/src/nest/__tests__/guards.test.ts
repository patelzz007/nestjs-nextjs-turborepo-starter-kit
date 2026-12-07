import "reflect-metadata";
import { ForbiddenException, UnauthorizedException, type ExecutionContext } from "@nestjs/common";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { describe, expect, it } from "vitest";

import { DependencyUnavailableError } from "@kit/core";

import { RouteAllowlist } from "../../route-allowlist";
import { AccessTokenGuard, type AccessTokenGuardPorts, type PresentedAccessToken } from "../access-token.guard";
import { MutationIntentGuard, type MutationIntentPorts } from "../mutation-intent.guard";
import { OptionalRefreshTokenGuard, RefreshTokenGuard, type RefreshTokenGuardPorts } from "../refresh-token.guard";
import { RestrictedSessionGuard, VerifiedEmailGuard } from "../session-guards";

/** A request as these guards read it. */
interface TestRequest {
	method: string;
	headers: Record<string, string>;
	route: string | undefined;
	user: { readonly sub: string; readonly restricted: string | null; readonly verified: boolean } | undefined;
	bound: { readonly sub: string; readonly viaBearer: boolean } | undefined;
	isPublic: boolean;
	isOptional: boolean;
}

/** A fresh request with the given parts. */
function request(parts: Partial<TestRequest> = {}): TestRequest {
	return { method: "GET", headers: {}, route: "/api/v1/x", user: undefined, bound: undefined, isPublic: false, isOptional: false, ...parts };
}

/** The guard context of one request. */
function contextOf(req: TestRequest): ExecutionContext {
	return new ExecutionContextHost([req, {}]);
}

/** The request back out of a context, as the ports see it. */
function requestIn(context: ExecutionContext): TestRequest {
	return context.switchToHttp().getRequest<TestRequest>();
}

type Revocation = "none" | "revoked" | "unreadable";

/** Access-token ports over the test request: token `good` verifies, anything else fails. */
function accessPorts(revocation: Revocation): AccessTokenGuardPorts<TestRequest, string> {
	return {
		isPublic: (context: ExecutionContext): boolean => requestIn(context).isPublic,
		isOptional: (context: ExecutionContext): boolean => requestIn(context).isOptional,
		authenticatedOtherwise: (req: TestRequest): boolean => req.headers["x-api-key"] !== undefined,
		presentedToken: (req: TestRequest): PresentedAccessToken | undefined => {
			const bearer = req.headers.authorization;
			const cookie = req.headers.cookie;
			if (bearer !== undefined) {
				return { token: bearer, viaBearer: true };
			}
			return cookie === undefined ? undefined : { token: cookie, viaBearer: false };
		},
		verify: (token: string): Promise<string> => (token === "good" ? Promise.resolve("u1") : Promise.reject(new UnauthorizedException("bad token"))),
		assertNotRevoked: (): Promise<void> => {
			if (revocation === "revoked") {
				return Promise.reject(new UnauthorizedException("revoked"));
			}
			return revocation === "unreadable" ? Promise.reject(new Error("db down")) : Promise.resolve();
		},
		bind: (req: TestRequest, sub: string, viaBearer: boolean): void => {
			req.bound = { sub, viaBearer };
		},
	};
}

/** The access-token guard under test. */
class TestAccessGuard extends AccessTokenGuard<TestRequest, string> {
	public constructor(revocation: Revocation = "none") {
		super(accessPorts(revocation));
	}
}

describe("AccessTokenGuard", () => {
	it("binds a verified Bearer or cookie token", async () => {
		const viaBearer = request({ headers: { authorization: "good" } });
		const viaCookie = request({ headers: { cookie: "good" } });

		await expect(new TestAccessGuard().canActivate(contextOf(viaBearer))).resolves.toBe(true);
		await new TestAccessGuard().canActivate(contextOf(viaCookie));
		expect([viaBearer.bound, viaCookie.bound]).toEqual([
			{ sub: "u1", viaBearer: true },
			{ sub: "u1", viaBearer: false },
		]);
	});

	it("refuses a missing token, an invalid one and a revoked one with 401", async () => {
		await expect(new TestAccessGuard().canActivate(contextOf(request()))).rejects.toMatchObject({ response: { error: "ACCESS_TOKEN_MISSING" } });
		await expect(new TestAccessGuard().canActivate(contextOf(request({ headers: { authorization: "bad" } })))).rejects.toBeInstanceOf(UnauthorizedException);
		await expect(new TestAccessGuard("revoked").canActivate(contextOf(request({ headers: { authorization: "good" } })))).rejects.toThrow("revoked");
	});

	it("answers 503 when the revocation state can't be read, never a sign-out", async () => {
		await expect(new TestAccessGuard("unreadable").canActivate(contextOf(request({ headers: { authorization: "good" } })))).rejects.toBeInstanceOf(DependencyUnavailableError);
	});

	it("steps aside for an API key, and lets a public route through", async () => {
		await expect(new TestAccessGuard().canActivate(contextOf(request({ headers: { "x-api-key": "k" } })))).resolves.toBe(true);
		const open = request({ isPublic: true, headers: { authorization: "good" } });
		await new TestAccessGuard().canActivate(contextOf(open));
		expect(open.bound).toBeUndefined();
	});

	it("with optional auth recognises a valid session and answers anything else as anonymous", async () => {
		const valid = request({ isPublic: true, isOptional: true, headers: { cookie: "good" } });
		const invalid = request({ isPublic: true, isOptional: true, headers: { cookie: "bad" } });
		const unreadable = request({ isPublic: true, isOptional: true, headers: { cookie: "good" } });

		await new TestAccessGuard().canActivate(contextOf(valid));
		await expect(new TestAccessGuard().canActivate(contextOf(invalid))).resolves.toBe(true);
		await expect(new TestAccessGuard("unreadable").canActivate(contextOf(unreadable))).resolves.toBe(true);
		await expect(new TestAccessGuard().canActivate(contextOf(request({ isPublic: true, isOptional: true })))).resolves.toBe(true);
		expect([valid.bound, invalid.bound, unreadable.bound]).toEqual([{ sub: "u1", viaBearer: false }, undefined, undefined]);
	});
});

/** Refresh ports: a `body` header is a token in the wrong place (a client error). */
const REFRESH_PORTS: RefreshTokenGuardPorts<TestRequest, string> = {
	presentedRefreshToken: (req: TestRequest): string | undefined => {
		if (req.headers.body !== undefined) {
			throw new UnauthorizedException({ error: "REFRESH_TOKEN_TRANSPORT_MISMATCH" });
		}
		if (req.headers.malformed !== undefined) {
			throw new Error("malformed body");
		}
		return req.headers.cookie;
	},
	verify: (token: string): Promise<string> => (token === "good" ? Promise.resolve("u1") : Promise.reject(new Error("expired"))),
	bind: (req: TestRequest, sub: string): void => {
		req.bound = { sub, viaBearer: false };
	},
};

/** The strict refresh guard under test. */
class TestRefreshGuard extends RefreshTokenGuard<TestRequest, string> {
	public constructor() {
		super(REFRESH_PORTS);
	}
}

/** The optional refresh guard under test. */
class TestOptionalRefreshGuard extends OptionalRefreshTokenGuard<TestRequest, string> {
	public constructor() {
		super(new TestRefreshGuard(), REFRESH_PORTS);
	}
}

describe("RefreshTokenGuard", () => {
	it("binds a valid refresh token, and refuses a missing or invalid one with 401", async () => {
		const valid = request({ headers: { cookie: "good" } });
		await expect(new TestRefreshGuard().canActivate(contextOf(valid))).resolves.toBe(true);
		expect(valid.bound?.sub).toBe("u1");

		await expect(new TestRefreshGuard().canActivate(contextOf(request()))).rejects.toMatchObject({ response: { error: "REFRESH_TOKEN_MISSING" } });
		await expect(new TestRefreshGuard().canActivate(contextOf(request({ headers: { cookie: "old" } })))).rejects.toMatchObject({
			response: { error: "REFRESH_TOKEN_INVALID" },
		});
	});

	it("optional: never blocks on a missing or invalid token, but still refuses a wrong source or a malformed body", async () => {
		await expect(new TestOptionalRefreshGuard().canActivate(contextOf(request()))).resolves.toBe(true);
		await expect(new TestOptionalRefreshGuard().canActivate(contextOf(request({ headers: { cookie: "old" } })))).resolves.toBe(true);
		await expect(new TestOptionalRefreshGuard().canActivate(contextOf(request({ headers: { body: "t" } })))).rejects.toMatchObject({
			response: { error: "REFRESH_TOKEN_TRANSPORT_MISMATCH" },
		});
		await expect(new TestOptionalRefreshGuard().canActivate(contextOf(request({ headers: { malformed: "1" } })))).rejects.toThrow("malformed body");
	});

	it("optional: lets a non-401 failure of the strict guard through to the caller", async () => {
		/** A strict guard whose binding fails unexpectedly. */
		class BrokenStrict extends RefreshTokenGuard<TestRequest, string> {
			public constructor() {
				super({
					...REFRESH_PORTS,
					bind: (): void => {
						throw new Error("context store down");
					},
				});
			}
		}
		/** The optional guard over the broken one. */
		class OptionalOverBroken extends OptionalRefreshTokenGuard<TestRequest, string> {
			public constructor() {
				super(new BrokenStrict(), REFRESH_PORTS);
			}
		}
		await expect(new OptionalOverBroken().canActivate(contextOf(request({ headers: { cookie: "good" } })))).rejects.toThrow("context store down");
	});
});

/** The restricted-session guard under test. */
class TestRestrictedGuard extends RestrictedSessionGuard<TestRequest> {
	public constructor() {
		super(new RouteAllowlist([{ method: "GET", pathSuffix: "/auth/me" }]), {
			isExempt: (context: ExecutionContext): boolean => requestIn(context).isPublic,
			restrictionOf: (req: TestRequest): string | null => req.user?.restricted ?? null,
			routeOf: (req: TestRequest): { readonly method: string; readonly template: string | undefined } => ({ method: req.method, template: req.route }),
		});
	}
}

describe("RestrictedSessionGuard", () => {
	const restricted = { sub: "u1", restricted: "Set up two-factor authentication to access this resource.", verified: true };

	it("lets full sessions, exempt routes and allowlisted routes through", () => {
		const guard = new TestRestrictedGuard();
		expect(guard.canActivate(contextOf(request({ user: { ...restricted, restricted: null } })))).toBe(true);
		expect(guard.canActivate(contextOf(request({ user: restricted, isPublic: true })))).toBe(true);
		expect(guard.canActivate(contextOf(request({ user: restricted, route: "/api/v1/auth/me" })))).toBe(true);
	});

	it("refuses a restricted session elsewhere, with its reason", () => {
		expect(() => new TestRestrictedGuard().canActivate(contextOf(request({ user: restricted, route: "/api/v1/admin" })))).toThrow(
			new ForbiddenException({ message: restricted.restricted, error: "RESTRICTED_SESSION" }),
		);
	});
});

/** The verified-email guard under test. */
class TestVerifiedEmailGuard extends VerifiedEmailGuard<TestRequest> {
	public constructor() {
		super({ isAuthenticated: (req: TestRequest): boolean => req.user !== undefined, isEmailVerified: (req: TestRequest): boolean => req.user?.verified === true });
	}
}

describe("VerifiedEmailGuard", () => {
	it("lets a verified account through and refuses an unverified or missing one", () => {
		const guard = new TestVerifiedEmailGuard();
		expect(guard.canActivate(contextOf(request({ user: { sub: "u1", restricted: null, verified: true } })))).toBe(true);
		expect(() => guard.canActivate(contextOf(request({ user: { sub: "u1", restricted: null, verified: false } })))).toThrow("Email verification required");
		expect(() => guard.canActivate(contextOf(request()))).toThrow("User not authenticated");
	});
});

const INTENT_PORTS: MutationIntentPorts<TestRequest> = {
	isSkipped: (context: ExecutionContext): boolean => requestIn(context).isPublic,
	usesAmbientCredentials: (req: TestRequest): boolean => req.headers["x-client-type"] !== "mobile",
	allowedOrigins: (): readonly string[] => ["https://app.test"],
	intentHeader: "X-Mutation-Intent",
	intentValue: "same-origin",
	apiKeyHeader: "X-API-Key",
};

/** The mutation-intent guard under test. */
class TestIntentGuard extends MutationIntentGuard<TestRequest> {
	public constructor() {
		super(INTENT_PORTS);
	}
}

describe("MutationIntentGuard", () => {
	const guard = new TestIntentGuard();
	const intent = { "x-mutation-intent": "same-origin" };

	it("exempts skipped routes, safe methods, explicit credentials and native client types", () => {
		expect(guard.canActivate(contextOf(request({ method: "POST", isPublic: true })))).toBe(true);
		expect(guard.canActivate(contextOf(request({ method: "get" })))).toBe(true);
		expect(guard.canActivate(contextOf(request({ method: "POST", headers: { authorization: "Bearer t" } })))).toBe(true);
		expect(guard.canActivate(contextOf(request({ method: "DELETE", headers: { "x-api-key": "k" } })))).toBe(true);
		expect(guard.canActivate(contextOf(request({ method: "PATCH", headers: { "x-client-type": "mobile" } })))).toBe(true);
	});

	it("needs the intent header and an allowed origin on a cookie mutation", () => {
		expect(guard.canActivate(contextOf(request({ method: "POST", headers: { ...intent, origin: "https://app.test" } })))).toBe(true);
		expect(guard.canActivate(contextOf(request({ method: "PUT", headers: { ...intent, referer: "https://app.test/page" } })))).toBe(true);
		expect(() => guard.canActivate(contextOf(request({ method: "POST", headers: { origin: "https://app.test" } })))).toThrow("Mutation intent header required");
		expect(() => guard.canActivate(contextOf(request({ method: "POST", headers: { ...intent, origin: "https://evil.test" } })))).toThrow("Cross-origin mutation rejected");
		expect(() => guard.canActivate(contextOf(request({ method: "POST", headers: intent })))).toThrow("Cross-origin mutation rejected");
	});
});
