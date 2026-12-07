import { ForbiddenException, type CanActivate, type ExecutionContext } from "@nestjs/common";

import { carriesExplicitCredential, firstHeaderValue, requestOrigin, type HeaderSource } from "../credentials";

/** The methods that change state, and so need proof of intent when the credential is ambient. */
const UNSAFE_METHODS: readonly string[] = ["POST", "PUT", "PATCH", "DELETE"];

/** The request facts the guard reads. */
export interface MutationIntentRequest extends HeaderSource {
	readonly method: string;
}

/**
 * What the mutation-intent guard needs from the product.
 *
 * **Design:** Ports (DIP).
 */
export interface MutationIntentPorts<TRequest extends MutationIntentRequest> {
	/** The route opts out (`@SkipMutationIntent()`: a webhook, a callback). */
	isSkipped(context: ExecutionContext): boolean;
	/** Whether the request's client type authenticates with ambient browser credentials (cookies). */
	usesAmbientCredentials(request: TRequest): boolean;
	/** The origins allowed to send mutations (the CORS allowlist). */
	allowedOrigins(): readonly string[];
	/** The intent header and the value first-party clients send (`X-Mutation-Intent: same-origin`). */
	readonly intentHeader: string;
	readonly intentValue: string;
	/** The header an integration sends its API key in. */
	readonly apiKeyHeader: string;
}

/**
 * Same-origin intent for cookie-authenticated unsafe requests (CSRF defence in depth). Safe methods, Bearer and API-key
 * requests, and client types without ambient credentials are exempt; the rest must send the intent header (403
 * `MUTATION_INTENT_REQUIRED`) from an allowed origin, read from `Origin` or `Referer` (403 `MUTATION_ORIGIN_REJECTED`).
 *
 * **How to use:** subclass it (restating `implements CanActivate`) and pass the product's ports.
 * **Where to use:** the global guard order.
 * **Design:** Template method; every product choice is a port (DIP, OCP).
 */
export abstract class MutationIntentGuard<TRequest extends MutationIntentRequest> implements CanActivate {
	/**
	 * Binds the guard to the product's ports.
	 *
	 * **How to use:** `super(ports)`.
	 * **Where to use:** concrete guard subclasses.
	 * **Design:** DIP.
	 */
	protected constructor(private readonly _ports: MutationIntentPorts<TRequest>) {}

	/**
	 * Lets an exempt request through; checks intent and origin on the rest.
	 *
	 * **How to use:** called by Nest.
	 * **Where to use:** Nest's guard pipeline.
	 * **Design:** Template method.
	 */
	public canActivate(context: ExecutionContext): boolean {
		if (this._ports.isSkipped(context)) {
			return true;
		}
		const request = context.switchToHttp().getRequest<TRequest>();
		if (!this.needsIntent(request)) {
			return true;
		}
		if (firstHeaderValue(request.headers[this._ports.intentHeader.toLowerCase()]) !== this._ports.intentValue) {
			throw new ForbiddenException({ message: "Mutation intent header required", error: "MUTATION_INTENT_REQUIRED" });
		}
		const origin = requestOrigin(request);
		if (origin === undefined || !this._ports.allowedOrigins().includes(origin)) {
			throw new ForbiddenException({ message: "Cross-origin mutation rejected", error: "MUTATION_ORIGIN_REJECTED" });
		}
		return true;
	}

	/**
	 * Whether the request is an unsafe one riding on an ambient credential.
	 *
	 * **Design:** SRP — the exemptions, in one place.
	 */
	private needsIntent(request: TRequest): boolean {
		return (
			UNSAFE_METHODS.includes(request.method.toUpperCase()) && !carriesExplicitCredential(request, this._ports.apiKeyHeader) && this._ports.usesAmbientCredentials(request)
		);
	}
}
