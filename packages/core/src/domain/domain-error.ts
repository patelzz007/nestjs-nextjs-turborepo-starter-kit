/** Primitive-only details so they serialise into the error envelope (ADR 016) safely. */
export type DomainErrorDetails = Record<string, string | number | boolean | null>;

/**
 * A broken business rule, named by a stable code. The product narrows `code` to its own code list once (an abstract
 * subclass declaring `public abstract override readonly code: TheProductsCode`), so every error it throws carries a
 * code the presentation layer can map to an HTTP status. The domain names failures; which status answers one is a
 * presentation decision.
 *
 * **How to use:** `class RewardSoldOutError extends AppDomainError { public readonly code = "CONFLICT"; constructor(id) { super("Sold out.", { id }) } }`.
 * **Where to use:** domain and application layers, for every expected business failure.
 * **Design:** abstract error base (typed code: presentation maps it, the domain stays HTTP-free — Dependency Inversion).
 */
export abstract class DomainError extends Error {
	public abstract readonly code: string;
	/** Primitive details for the error envelope. */
	public readonly details: DomainErrorDetails;

	/**
	 * Sets the message, the details and the error's name (the concrete class's).
	 *
	 * **How to use:** `super("Reward not found.", { rewardId })` from the subclass.
	 * **Where to use:** subclasses only (protected).
	 * **Design:** protected constructor (`new.target` names the concrete error).
	 */
	protected constructor(message: string, details: DomainErrorDetails = {}) {
		super(message);
		this.name = new.target.name;
		this.details = details;
	}
}
