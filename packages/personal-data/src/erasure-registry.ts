// ============================================
// erasure-registry.ts — account erasure assembled from every module, without importing any
// ============================================
// Design: Registry + Plugin. Each module registers its own eraser and blockers (Open/Closed: a new module adds a
// registration, never edits the erasure use case); the module that owns accounts provides the gateway (Dependency
// Inversion). Duplicate registrations fail at boot (fail fast).

/**
 * One module's part of account erasure: removes or ends its own rows about the person and clears copied personal
 * values in rows it keeps. Idempotent: a rerun after a crash changes nothing more. Returns how many rows it changed.
 */
export interface PersonalDataEraser<TSubject> {
	readonly section: string;
	erase(subject: TSubject): Promise<number>;
}

/** Something that stops an erasure until it is resolved (owning a tenant, an open recovery, a pending payment). */
export interface ErasureBlocker {
	readonly name: string;
	/** People-readable reasons it is blocked; empty when it isn't. */
	blockers(userId: string, email: string): Promise<readonly string[]>;
}

/** What the registry says when erasure runs before the module that owns accounts provided its gateway. */
export interface ErasureRegistryOptions {
	readonly missingGatewayMessage: string;
}

/**
 * Every module registers its eraser and blockers here, and the module that owns accounts provides the account
 * gateway, so erasure is carried out without importing any module.
 *
 * **How to use:** one instance per service; `registry.registerEraser(…)` from each module's `onModuleInit`; the
 * erasure use case reads `erasers()`, `blockers()` and `accountGateway()`.
 * **Where to use:** the privacy / account-deletion feature.
 * **Design:** Registry (plugin points), fail-fast on duplicates; generic over the subject and gateway types.
 */
export class PersonalDataErasureRegistry<TSubject, TGateway> {
	private readonly _erasersBySection: Map<string, PersonalDataEraser<TSubject>> = new Map<string, PersonalDataEraser<TSubject>>();
	private readonly _blockersByName: Map<string, ErasureBlocker> = new Map<string, ErasureBlocker>();
	private _gateway: TGateway | null = null;
	private readonly _options: ErasureRegistryOptions;

	/**
	 * An empty registry.
	 *
	 * **How to use:** `new PersonalDataErasureRegistry<Subject, Gateway>({ missingGatewayMessage })`.
	 * **Where to use:** the composition root (a singleton provider).
	 * **Design:** constructor injection of the wiring-error text.
	 */
	public constructor(options: ErasureRegistryOptions) {
		this._options = options;
	}

	/**
	 * Adds one module's eraser; a second eraser for the same section is a wiring error.
	 *
	 * **How to use:** `registry.registerEraser({ section: "rewards", erase: (subject) => … })`.
	 * **Where to use:** each module's start-up.
	 * **Design:** plugin registration, fail fast.
	 */
	public registerEraser(eraser: PersonalDataEraser<TSubject>): void {
		if (this._erasersBySection.has(eraser.section)) {
			throw new Error(`Two erasers claim the section "${eraser.section}"`);
		}
		this._erasersBySection.set(eraser.section, eraser);
	}

	/**
	 * Adds one blocker; a second blocker with the same name is a wiring error.
	 *
	 * **How to use:** `registry.registerBlocker({ name: "tenant-owner", blockers: (userId) => … })`.
	 * **Where to use:** modules that can veto an erasure.
	 * **Design:** plugin registration, fail fast.
	 */
	public registerBlocker(blocker: ErasureBlocker): void {
		if (this._blockersByName.has(blocker.name)) {
			throw new Error(`Two erasure blockers are named "${blocker.name}"`);
		}
		this._blockersByName.set(blocker.name, blocker);
	}

	/**
	 * Sets the account gateway — once.
	 *
	 * **How to use:** `registry.provideAccountGateway(accounts)` from the identity module.
	 * **Where to use:** the module that owns accounts only.
	 * **Design:** Dependency Inversion (the erasure use case depends on the gateway type, not the module).
	 */
	public provideAccountGateway(gateway: TGateway): void {
		if (this._gateway !== null) {
			throw new Error("The erasure account gateway is provided twice");
		}
		this._gateway = gateway;
	}

	/**
	 * Every eraser, by section (a stable order).
	 *
	 * **How to use:** `for (const eraser of registry.erasers()) changed += await eraser.erase(subject)`.
	 * **Where to use:** the erasure use case.
	 * **Design:** read-only snapshot, deterministic order.
	 */
	public erasers(): readonly PersonalDataEraser<TSubject>[] {
		return [...this._erasersBySection.values()].sort((left, right): number => left.section.localeCompare(right.section));
	}

	/**
	 * Every blocker, by name (a stable order).
	 *
	 * **How to use:** gather every blocker's reasons before erasing.
	 * **Where to use:** the erasure pre-check.
	 * **Design:** read-only snapshot, deterministic order.
	 */
	public blockers(): readonly ErasureBlocker[] {
		return [...this._blockersByName.values()].sort((left, right): number => left.name.localeCompare(right.name));
	}

	/**
	 * The account gateway; erasure can't run without it, so its absence is a wiring error.
	 *
	 * **How to use:** `await registry.accountGateway().anonymise(userId)`.
	 * **Where to use:** the erasure use case.
	 * **Design:** fail-fast accessor.
	 */
	public accountGateway(): TGateway {
		if (this._gateway === null) {
			throw new Error(this._options.missingGatewayMessage);
		}
		return this._gateway;
	}
}
