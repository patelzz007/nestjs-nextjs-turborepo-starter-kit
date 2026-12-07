import { UnauthorizedException, type CanActivate, type ExecutionContext } from "@nestjs/common";

import { DependencyUnavailableError } from "@kit/core";
import { CaughtValueSchema, caughtValueError } from "@kit/core/contracts";

/** A token the request presented, and whether it came as a Bearer header (otherwise a cookie). */
export interface PresentedAccessToken {
	readonly token: string;
	readonly viaBearer: boolean;
}

/**
 * What the access-token guard needs from the product.
 *
 * **Design:** Ports (DIP) — route metadata, token transport, verification, revocation and binding are the product's;
 * the guard owns only the order and the failure mapping.
 */
export interface AccessTokenGuardPorts<TRequest extends object, TPayload> {
	/** The route needs no access token (`@Public()`). */
	isPublic(context: ExecutionContext): boolean;
	/** On a public route, recognise a caller who has a valid session anyway (`@OptionalAuth()`). */
	isOptional(context: ExecutionContext): boolean;
	/** The request is already authenticated another way (a verified API key): the guard steps aside. */
	authenticatedOtherwise(request: TRequest): boolean;
	/** The token the request presents: a Bearer header first, then the client type's cookie; undefined when none. */
	presentedToken(request: TRequest): PresentedAccessToken | undefined;
	/** Verifies signature, expiry and claims; throws `UnauthorizedException` on any failure. */
	verify(token: string): Promise<TPayload>;
	/**
	 * Checks server-side revocation (token version, deactivated account, revoked session). A genuine revocation throws
	 * `UnauthorizedException`; anything else thrown means the state could not be read.
	 */
	assertNotRevoked(payload: TPayload): Promise<void>;
	/** Attaches the verified payload to the request and the request context. */
	bind(request: TRequest, payload: TPayload, viaBearer: boolean): void;
}

/**
 * The access-token guard every product needs:
 *
 * - a public route passes (and with optional auth, a valid session is still recognised; anything else is anonymous);
 * - a request authenticated another way (an API key) passes;
 * - otherwise the Bearer header or the cookie must carry a token that verifies and is not revoked (401 otherwise);
 * - failing to READ the revocation state is 503 `SERVICE_UNAVAILABLE`, never a 401 that would sign a valid user out.
 *
 * **How to use:** subclass it (restating `implements CanActivate`), inject the product's collaborators and pass its
 * ports to `super`.
 * **Where to use:** the product's global guard order, before authorization.
 * **Design:** Template method — the steps and failure mapping are fixed (SRP), every product-specific read is a port
 * (DIP, OCP); Inheritance for the Nest-facing class.
 */
export abstract class AccessTokenGuard<TRequest extends object, TPayload> implements CanActivate {
	/**
	 * Binds the guard to the product's ports.
	 *
	 * **How to use:** `super(ports)` from the subclass constructor.
	 * **Where to use:** concrete guard subclasses.
	 * **Design:** DIP — every collaborator is injected.
	 */
	protected constructor(private readonly _ports: AccessTokenGuardPorts<TRequest, TPayload>) {}

	/**
	 * Lets the request through or refuses it, as described on the class.
	 *
	 * **How to use:** called by Nest.
	 * **Where to use:** Nest's guard pipeline.
	 * **Design:** Template method.
	 */
	public async canActivate(context: ExecutionContext): Promise<boolean> {
		const request = this.requestOf(context);
		if (this._ports.isPublic(context)) {
			if (this._ports.isOptional(context)) {
				await this.recogniseOptionalCaller(request);
			}
			return true;
		}
		if (this._ports.authenticatedOtherwise(request)) {
			return true;
		}
		const presented = this._ports.presentedToken(request);
		if (presented === undefined) {
			throw new UnauthorizedException({
				message: "Authentication required. Send a Bearer token or ensure the access token cookie is set.",
				error: "ACCESS_TOKEN_MISSING",
			});
		}
		await this.authenticate(request, presented);
		return true;
	}

	/**
	 * The HTTP request of the context, typed as the product's request.
	 *
	 * **How to use:** `this.requestOf(context)`.
	 * **Where to use:** inside the guard and its subclasses.
	 * **Design:** Template-method hook; Nest's `getRequest` is generic, so the type is the product's.
	 */
	protected requestOf(context: ExecutionContext): TRequest {
		return context.switchToHttp().getRequest<TRequest>();
	}

	/**
	 * Verifies a presented token, checks it is not revoked, and binds it.
	 *
	 * **Design:** SRP — the authentication itself, shared by the strict and the optional path.
	 */
	private async authenticate(request: TRequest, presented: PresentedAccessToken): Promise<void> {
		const payload = await this._ports.verify(presented.token);
		try {
			await this._ports.assertNotRevoked(payload);
		} catch (error) {
			if (error instanceof UnauthorizedException) {
				throw error;
			}
			throw new DependencyUnavailableError({
				message: "Session validation is temporarily unavailable. Please retry.",
				cause: caughtValueError(CaughtValueSchema.safeParse(error).data),
			});
		}
		this._ports.bind(request, payload, presented.viaBearer);
	}

	/**
	 * Optional auth: binds a valid session; anything else leaves the caller anonymous (never an error).
	 *
	 * **Design:** SRP — the lenient path.
	 */
	private async recogniseOptionalCaller(request: TRequest): Promise<void> {
		const presented = this._ports.presentedToken(request);
		if (presented === undefined) {
			return;
		}
		try {
			await this.authenticate(request, presented);
		} catch {
			// Invalid, expired or revoked token, or revocation state unreadable: answer as anonymous.
		}
	}
}
