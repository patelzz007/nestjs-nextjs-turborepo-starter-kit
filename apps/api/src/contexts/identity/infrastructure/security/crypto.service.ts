import { Inject, Injectable } from "@nestjs/common";
import { isTokenDigest, numericCode, randomToken, secureEquals, tokenDigest } from "@kit/encryption";
import { BcryptPasswordHasher } from "@kit/password";

import { TypedConfigService } from "../../../../config/typed-config.service";
import type { CredentialCryptoPort } from "../../application/ports/credential-crypto.port";

@Injectable()
/**
 * bcrypt hashing (`@kit/password`) and one-time secrets (`@kit/encryption`). The provider e2e tests spy on
 * (`app.get(CryptoService)`).
 */
export class CryptoService implements CredentialCryptoPort {
	private readonly hasher: BcryptPasswordHasher;

	public constructor(@Inject(TypedConfigService) config: Pick<TypedConfigService, "auth">) {
		this.hasher = new BcryptPasswordHasher(config.auth.bcryptSaltRounds);
	}

	/** Hash a value using bcrypt with the configured salt rounds. */
	public async hash(data: string): Promise<string> {
		return this.hasher.hash(data);
	}

	/** Compare a plaintext value against a bcrypt hash. */
	public async compare(data: string, hash: string): Promise<boolean> {
		return this.hasher.verify(data, hash);
	}

	/** A cryptographically random token string (64 hex chars): password reset tokens and other one-time secrets. */
	public generateRandomToken(): string {
		return randomToken();
	}

	/** Deterministic SHA-256 digest for indexed one-time token lookup. */
	public hashTokenDigest(rawToken: string): string {
		return tokenDigest(rawToken);
	}

	/**
	 * The at-rest form of a refresh-token JWT: its SHA-256 digest — never bcrypt.
	 *
	 * bcrypt reads only the first 72 bytes of its input, and every refresh JWT of
	 * a user shares those bytes (the JOSE header plus the start of the `sub`
	 * claim). A bcrypt hash would therefore match ANY refresh token of that
	 * user, so rotation and reuse detection would silently accept an old,
	 * already-rotated token. A refresh JWT is a signed, high-entropy secret, so a
	 * fast cryptographic digest is the right at-rest form (as for reset tokens).
	 */
	public hashRefreshToken(refreshToken: string): string {
		return tokenDigest(refreshToken);
	}

	/** Constant-time check of a presented refresh-token JWT against a stored {@link hashRefreshToken} digest. */
	public matchesRefreshToken(refreshToken: string, storedDigest: string): boolean {
		return secureEquals(tokenDigest(refreshToken), storedDigest);
	}

	/**
	 * Whether a stored refresh-token hash is a {@link hashRefreshToken} digest.
	 * Rows written before the digest (bcrypt hashes) are not: they cannot be
	 * verified safely, so their session simply has to sign in again.
	 */
	public isRefreshTokenDigest(storedHash: string): boolean {
		return isTokenDigest(storedHash);
	}

	/** Generate a numeric one-time code (e.g. login verification OTP). */
	public generateNumericCode(length: number): string {
		return numericCode(length);
	}
}
