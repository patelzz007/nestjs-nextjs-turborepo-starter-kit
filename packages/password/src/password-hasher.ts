import bcrypt from "bcrypt";

/** bcrypt's work factor by default: 2^12 rounds, about a quarter of a second on a server core in 2026. */
export const DEFAULT_BCRYPT_ROUNDS = 12;

/**
 * Hashes passwords for storage and verifies a presented one against a stored hash.
 *
 * **How to use:** `const stored = await hasher.hash(password);` on sign-up; `await hasher.verify(presented, stored)` on
 * sign-in.
 * **Where to use:** wherever a product stores a secret a person chose (passwords; never high-entropy tokens, which take
 * a fast digest — `@kit/encryption`'s `tokenDigest`).
 * **Design:** DIP — products depend on this port; OCP — another algorithm (Argon2) is another subclass.
 */
export abstract class PasswordHasher {
	/**
	 * A salted, slow hash of the password.
	 *
	 * **How to use:** `await hasher.hash(password)`.
	 * **Where to use:** storing a new password.
	 * **Design:** Template — each algorithm implements it.
	 */
	public abstract hash(password: string): Promise<string>;

	/**
	 * Whether the password matches the stored hash (in constant time within the algorithm).
	 *
	 * **How to use:** `if (!(await hasher.verify(presented, stored))) refuse();`.
	 * **Where to use:** sign-in and re-authentication.
	 * **Design:** Template — each algorithm implements it.
	 */
	public abstract verify(password: string, storedHash: string): Promise<boolean>;
}

/**
 * bcrypt. It reads only the first 72 bytes of its input: fine for passwords a person types, wrong for long tokens.
 *
 * **How to use:** `new BcryptPasswordHasher(12)`.
 * **Where to use:** the product's password storage.
 * **Design:** Inheritance / LSP — a drop-in `PasswordHasher`; the cost is configuration, not code.
 */
export class BcryptPasswordHasher extends PasswordHasher {
	/**
	 * Keeps the work factor.
	 *
	 * **How to use:** `new BcryptPasswordHasher(config.bcryptSaltRounds)`.
	 * **Where to use:** once, where the product binds its hasher.
	 * **Design:** DIP — the cost is injected.
	 */
	public constructor(private readonly _rounds: number = DEFAULT_BCRYPT_ROUNDS) {
		super();
	}

	/**
	 * A bcrypt hash at the configured cost.
	 *
	 * **How to use:** through the port.
	 * **Where to use:** through the port.
	 * **Design:** Adapter over `bcrypt`.
	 */
	public hash(password: string): Promise<string> {
		return bcrypt.hash(password, this._rounds);
	}

	/**
	 * bcrypt's comparison.
	 *
	 * **How to use:** through the port.
	 * **Where to use:** through the port.
	 * **Design:** Adapter over `bcrypt`.
	 */
	public verify(password: string, storedHash: string): Promise<boolean> {
		return bcrypt.compare(password, storedHash);
	}
}
