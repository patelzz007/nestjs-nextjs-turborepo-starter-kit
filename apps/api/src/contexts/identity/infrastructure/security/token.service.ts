import { randomUUID } from "node:crypto";

import { Inject, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { expiryToSeconds, JwtCodec, type JwtVerification } from "@kit/auth-session";
import {
	AccessTokenPayloadSchema,
	EmailVerificationTokenPayloadSchema,
	TwoFactorChallengeRefPayloadSchema,
	type TwoFactorChallengeRefPayload,
	RefreshTokenPayloadSchema,
	type AccessTokenPayload,
	type FlatUserResponse,
	type RefreshTokenPayload,
	EMAIL_VERIFICATION_LINK_TTL_HOURS,
} from "@workspace/shared";

import { TypedConfigService } from "../../../../config/typed-config.service";
import { IMPERSONATION_TOKEN_TTL_SECONDS } from "../../domain/aggregates/impersonation-session.aggregate";
import type { SessionScope } from "../../domain/policies/session-restriction.policy";
import type { AccessTokenVerifierPort } from "../../../../platform/application/ports/access-token.port";
import type { IdentityTokensPort, VerifiedChallengeRef } from "../../application/ports/identity-tokens.port";

/** Seconds a two-factor challenge reference is valid (the challenge itself lives 10 minutes). */
const CHALLENGE_REF_EXPIRY_SECONDS = 600;

/** Seconds per hour — converts the shared email-link lifetime (hours) to a JWT `expiresIn`. */
const SECONDS_PER_HOUR = 3600;

export interface AccessTokenGenerationOptions {
	readonly sessionScope?: SessionScope | undefined;
	readonly mfaAssuredAt?: number | undefined;
}

export interface SessionTokenGenerationOptions {
	readonly sessionScope: SessionScope;
	readonly mfaAssuredAt?: number | undefined;
}

@Injectable()
/**
 * JWT issuer and verifier of every identity token (access, refresh, email verification, impersonation, 2FA challenge
 * reference), one `@kit/auth-session` codec per kind, each under its own secret.
 */
export class TokenService implements IdentityTokensPort, AccessTokenVerifierPort {
	private readonly logger: Logger = new Logger(TokenService.name);
	private readonly access: JwtCodec<typeof AccessTokenPayloadSchema>;
	private readonly refresh: JwtCodec<typeof RefreshTokenPayloadSchema>;
	private readonly emailVerification: JwtCodec<typeof EmailVerificationTokenPayloadSchema>;
	private readonly challengeRef: JwtCodec<typeof TwoFactorChallengeRefPayloadSchema>;

	public constructor(@Inject(TypedConfigService) private readonly config: Pick<TypedConfigService, "auth">) {
		this.access = new JwtCodec(AccessTokenPayloadSchema, config.auth.jwtAccessSecret);
		this.refresh = new JwtCodec(RefreshTokenPayloadSchema, config.auth.jwtRefreshSecret);
		this.emailVerification = new JwtCodec(EmailVerificationTokenPayloadSchema, config.auth.emailVerificationSecret);
		this.challengeRef = new JwtCodec(TwoFactorChallengeRefPayloadSchema, config.auth.twoFactorPendingSecret);
	}

	/**
	 * Generate an access token and a refresh token in parallel.
	 *
	 * @param user - The FlatUserResponse to embed (roles and permissions are included)
	 * @param refreshTokenId - The UUID of the refresh token record — the device
	 *   session: the refresh token's `jti` and the access token's `sid` (ADR 034).
	 *   Rotation updates the row in place, so it is stable for the session's life.
	 */
	public async generateTokens(
		user: FlatUserResponse,
		refreshTokenId: string,
		options: AccessTokenGenerationOptions = {},
	): Promise<{ accessToken: string; refreshToken: string }> {
		// `jti` is the session (refresh-token row) id and stays the same across
		// rotations, and `iat` has one-second resolution — without a per-issue
		// nonce, two rotations within the same second would mint the SAME token,
		// so the "rotated" token would still be the current one and reuse
		// detection could not tell a replay from a legitimate refresh.
		const [accessToken, refreshToken] = await Promise.all([
			this.generateAccessToken(user, refreshTokenId, options),
			this.refresh.sign(
				{ sub: user.id, email: user.email, jti: refreshTokenId, tokenType: "refresh", nonce: randomUUID() },
				expiryToSeconds(this.config.auth.jwtRefreshExpiry),
			),
		]);
		return { accessToken, refreshToken };
	}

	/**
	 * Generate rotated session tokens with an explicit scope (login / refresh).
	 * Callers must pass `sessionScope` — refresh must never default to `full`.
	 */
	public async generateSessionTokens(
		user: FlatUserResponse,
		refreshTokenId: string,
		options: SessionTokenGenerationOptions,
	): Promise<{ accessToken: string; refreshToken: string }> {
		return this.generateTokens(user, refreshTokenId, options);
	}

	/** Generate a fresh access token for an existing device session (`sid`), without rotating its refresh token. */
	public async generateAccessToken(user: FlatUserResponse, sessionId: string, options: AccessTokenGenerationOptions = {}): Promise<string> {
		const accessPayload: AccessTokenPayload = {
			...this.identityClaimsOf(user),
			sessionScope: options.sessionScope ?? "full",
			mfaAssuredAt: options.mfaAssuredAt,
			sid: sessionId,
		};
		return this.access.sign(accessPayload, expiryToSeconds(this.config.auth.jwtAccessExpiry));
	}

	/**
	 * Verify an access token and return the decoded payload.
	 * Throws UnauthorizedException with distinct messages for expired vs invalid tokens.
	 */
	public async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
		return this.verifiedOrThrow(await this.access.verify(token), "Access token", {
			expired: { message: "Access token has expired", error: "ACCESS_TOKEN_EXPIRED" },
			invalid: { message: "Invalid or malformed access token", error: "ACCESS_TOKEN_INVALID" },
		});
	}

	/**
	 * Verify a refresh token and return the decoded payload.
	 * Throws UnauthorizedException with distinct messages.
	 */
	public async verifyRefreshToken(token: string): Promise<RefreshTokenPayload> {
		return this.verifiedOrThrow(await this.refresh.verify(token), "Refresh token", {
			expired: { message: "Refresh token has expired", error: "REFRESH_TOKEN_EXPIRED" },
			invalid: { message: "Invalid or malformed refresh token", error: "REFRESH_TOKEN_INVALID" },
		});
	}

	/** Generate a short-lived email verification JWT for the given email. */
	public async generateEmailVerificationToken(email: string): Promise<string> {
		return this.emailVerification.sign({ sub: email, purpose: "email_verification" }, EMAIL_VERIFICATION_LINK_TTL_HOURS * SECONDS_PER_HOUR);
	}

	/** Verify an email verification token and return the email. */
	public async verifyEmailToken(token: string): Promise<string> {
		const verification = await this.emailVerification.verify(token);
		if (verification.kind !== "valid") {
			throw new UnauthorizedException("Invalid or expired verification token");
		}
		return verification.payload.sub;
	}

	/**
	 * Generate a short-lived impersonation access token.
	 * Used when a SuperAdmin impersonates another user.
	 * No refresh token is created — the SuperAdmin's original session remains intact.
	 * The token is bound to its server-side impersonation session
	 * (`impersonationSessionId`), which `AuthGuard` checks on every request, so
	 * stopping the impersonation revokes the token before it expires.
	 *
	 * @param user - The impersonated user's FlatUserResponse
	 * @param originalUserId - The SuperAdmin's actual user ID
	 * @param impersonationSessionId - The `ImpersonationSession` row id
	 */
	public async generateImpersonationToken(user: FlatUserResponse, originalUserId: string, impersonationSessionId: string): Promise<string> {
		const payload: AccessTokenPayload = { ...this.identityClaimsOf(user), isImpersonating: true, originalUserId, impersonationSessionId };
		return this.access.sign(payload, IMPERSONATION_TOKEN_TTL_SECONDS);
	}

	/** Signs the reference of a two-factor login challenge (the `tempToken` between password and second factor). */
	public async signChallengeRef(payload: TwoFactorChallengeRefPayload): Promise<string> {
		return this.challengeRef.sign(payload, CHALLENGE_REF_EXPIRY_SECONDS);
	}

	/** Verifies a challenge reference. Throws 401 for an expired or invalid one. */
	public async verifyChallengeRef(token: string): Promise<VerifiedChallengeRef> {
		const verification = await this.challengeRef.verify(token);
		if (verification.kind === "expired") {
			throw new UnauthorizedException("MFA challenge expired — sign in again");
		}
		if (verification.kind === "invalid") {
			this.logClaimsMisfit("MFA challenge ref", verification);
			throw new UnauthorizedException("Invalid or expired MFA challenge");
		}
		const { payload } = verification;
		return {
			userId: payload.sub,
			challengeId: payload.challengeId,
			purpose: payload.purpose,
			// A reference signed before magic links carries no first factor: it followed a password.
			firstFactor: payload.firstFactor ?? "PASSWORD",
			clientType: payload.clientType,
			deviceInfo: payload.deviceInfo,
			ipAddress: payload.ipAddress,
		};
	}

	/** The identity claims every access token carries (the JWT holds identity and lightweight flags only). */
	private identityClaimsOf(user: FlatUserResponse): Omit<AccessTokenPayload, "sessionScope" | "mfaAssuredAt" | "sid"> {
		return {
			sub: user.id,
			id: user.id,
			email: user.email,
			fullName: user.fullName,
			isActive: user.isActive,
			isSuperAdmin: user.isSuperAdmin,
			isEmailVerified: user.isEmailVerified,
			hasAdminAccess: user.hasAdminAccess,
			tokenVersion: user.tokenVersion,
		};
	}

	/** A verified payload, or the 401 its verdict calls for (claims that do not fit are logged as a schema failure). */
	private verifiedOrThrow<TPayload>(
		verification: JwtVerification<TPayload>,
		label: string,
		errors: { readonly expired: { readonly message: string; readonly error: string }; readonly invalid: { readonly message: string; readonly error: string } },
	): TPayload {
		switch (verification.kind) {
			case "valid":
				return verification.payload;
			case "expired":
				throw new UnauthorizedException(errors.expired);
			case "invalid":
				this.logClaimsMisfit(label, verification);
				throw new UnauthorizedException(errors.invalid);
		}
	}

	/** Logs a token whose signature checked out but whose claims did not (a deploy mismatch worth seeing). */
	private logClaimsMisfit(label: string, verification: { readonly cause: "signature" | "claims"; readonly reason: string }): void {
		if (verification.cause === "claims") {
			this.logger.error(`${label} payload failed schema validation: ${verification.reason}`);
		}
	}
}
