import { UnauthorizedException, type CanActivate, type ExecutionContext } from "@nestjs/common";

/**
 * What the refresh-token guard needs from the product.
 *
 * **Design:** Ports (DIP).
 */
export interface RefreshTokenGuardPorts<TRequest extends object, TPayload> {
	/**
	 * The refresh token the request presents through the one source its client type may use (a browser's httpOnly
	 * cookie, a native app's body), or undefined. Throws for a token in the wrong source or a malformed body: those
	 * are client errors, never an absent session.
	 */
	presentedRefreshToken(request: TRequest): string | undefined;
	/** Verifies the refresh token; throws on any failure. */
	verify(token: string): Promise<TPayload>;
	/** Attaches the verified payload to the request and binds its subject as the principal. */
	bind(request: TRequest, payload: TPayload): void;
}

/**
 * Requires a valid refresh token: a missing one is 401 `REFRESH_TOKEN_MISSING`, one that fails verification 401
 * `REFRESH_TOKEN_INVALID`.
 *
 * **How to use:** subclass it (restating `implements CanActivate`) and pass the product's ports to `super`; or
 * construct the concrete subclass inside {@link OptionalRefreshTokenGuard}.
 * **Where to use:** the refresh route.
 * **Design:** Template method (SRP for the failure mapping); ports for the transport and the token service (DIP).
 */
export abstract class RefreshTokenGuard<TRequest extends object, TPayload> implements CanActivate {
	/**
	 * Binds the guard to the product's ports.
	 *
	 * **How to use:** `super(ports)`.
	 * **Where to use:** concrete guard subclasses.
	 * **Design:** DIP.
	 */
	protected constructor(private readonly _ports: RefreshTokenGuardPorts<TRequest, TPayload>) {}

	/**
	 * Reads, verifies and binds the refresh token, or refuses.
	 *
	 * **How to use:** called by Nest.
	 * **Where to use:** Nest's guard pipeline.
	 * **Design:** Template method.
	 */
	public async canActivate(context: ExecutionContext): Promise<boolean> {
		const request = context.switchToHttp().getRequest<TRequest>();
		const token = this._ports.presentedRefreshToken(request);
		if (token === undefined) {
			throw new UnauthorizedException({ message: "Refresh token not found", error: "REFRESH_TOKEN_MISSING" });
		}
		const payload = await this.verified(token);
		this._ports.bind(request, payload);
		return true;
	}

	/**
	 * The verified payload, any verification failure becoming one 401.
	 *
	 * **Design:** SRP — the failure mapping.
	 */
	private async verified(token: string): Promise<TPayload> {
		try {
			return await this._ports.verify(token);
		} catch {
			throw new UnauthorizedException({ message: "Invalid or expired refresh token", error: "REFRESH_TOKEN_INVALID" });
		}
	}
}

/**
 * Like {@link RefreshTokenGuard}, but never blocks on a missing or invalid token: a valid one is bound, otherwise the
 * request proceeds anonymously. A token in the wrong source or a malformed body still fails (client errors). For an
 * idempotent logout, whose stale httpOnly cookies must still be cleared.
 *
 * **How to use:** subclass it with the strict guard and the same transport port: `super(strictGuard, ports)`.
 * **Where to use:** the logout route.
 * **Design:** Decorator over the strict guard (composition: it only refuses to block); Template method.
 */
export abstract class OptionalRefreshTokenGuard<TRequest extends object, TPayload> implements CanActivate {
	/**
	 * Wraps the strict guard.
	 *
	 * **How to use:** `super(new ProductRefreshTokenGuard(…), ports)`.
	 * **Where to use:** concrete guard subclasses.
	 * **Design:** Composition (the strict guard does the reading and verifying).
	 */
	protected constructor(
		private readonly _strict: RefreshTokenGuard<TRequest, TPayload>,
		private readonly _ports: Pick<RefreshTokenGuardPorts<TRequest, TPayload>, "presentedRefreshToken">,
	) {}

	/**
	 * Binds a valid refresh token when there is one; always lets the request through unless it is malformed.
	 *
	 * **How to use:** called by Nest.
	 * **Where to use:** Nest's guard pipeline.
	 * **Design:** Template method.
	 */
	public async canActivate(context: ExecutionContext): Promise<boolean> {
		// Throws for a wrong-source token or a malformed body — before the lenient part below.
		this._ports.presentedRefreshToken(context.switchToHttp().getRequest<TRequest>());
		try {
			await this._strict.canActivate(context);
		} catch (error) {
			if (!(error instanceof UnauthorizedException)) {
				throw error;
			}
		}
		return true;
	}
}
