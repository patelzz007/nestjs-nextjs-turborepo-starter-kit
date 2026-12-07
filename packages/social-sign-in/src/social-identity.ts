import type { SocialProvider } from "./contracts/index";
import type { SocialProfile } from "./social-profile";

/** A linked identity's stored state: one provider account linked to one product account. */
export interface SocialIdentityState {
	readonly id: string;
	readonly userId: string;
	readonly provider: SocialProvider;
	/** The provider's stable id for the person; with `provider`, unique among linked identities. */
	readonly subject: string;
	/** The email the provider last reported (shown on the account page; never used to find the account again). */
	readonly email: string | null;
	readonly emailVerified: boolean;
	readonly displayName: string | null;
	/** Epoch ms of the link. */
	readonly linkedAt: number;
	/** Epoch ms of the last sign-in through this identity; `null` when only linked. */
	readonly lastSignInAt: number | null;
}

/**
 * A provider account linked to a product account. Found by `(provider, subject)` on every sign-in; the email and
 * name it carries are only what the provider last said, refreshed on each sign-in.
 *
 * **How to use:** `SocialIdentity.link({ id, userId, profile }, now)`; on a later sign-in `identity.recordSignIn(profile, now)`.
 * **Where to use:** the product's callback command (sign-in and link) and the account page's list.
 * **Design:** Encapsulation — state changes only through its methods; SRP — the link's lifecycle only.
 */
export class SocialIdentity {
	/**
	 * Keeps the state.
	 *
	 * **Design:** Encapsulation — private; the static factories are the ways in.
	 */
	private constructor(private _state: SocialIdentityState) {}

	/**
	 * A new link of `profile` to the account, made at `now`.
	 *
	 * **How to use:** `SocialIdentity.link({ id, userId, profile }, now)`.
	 * **Where to use:** completing a `LINK` attempt, or an automatic link the linking rule allows.
	 * **Design:** Factory method — the stored fields come from the verified profile only.
	 */
	public static link(input: { readonly id: string; readonly userId: string; readonly profile: SocialProfile }, now: number): SocialIdentity {
		const { profile } = input;
		return new SocialIdentity({
			id: input.id,
			userId: input.userId,
			provider: profile.provider,
			subject: profile.subject,
			email: profile.email,
			emailVerified: profile.emailVerified,
			displayName: profile.name,
			linkedAt: now,
			lastSignInAt: null,
		});
	}

	/**
	 * A stored identity.
	 *
	 * **How to use:** `SocialIdentity.rehydrate(rowToState(row))`.
	 * **Where to use:** repositories only.
	 * **Design:** Factory method — the way back from storage.
	 */
	public static rehydrate(state: SocialIdentityState): SocialIdentity {
		return new SocialIdentity(state);
	}

	/**
	 * The row id.
	 *
	 * **How to use:** `identity.id`.
	 * **Where to use:** repositories, unlinking.
	 * **Design:** Encapsulation — read-only.
	 */
	public get id(): string {
		return this._state.id;
	}

	/**
	 * The product account it signs in.
	 *
	 * **How to use:** `identity.userId`.
	 * **Where to use:** loading the account after a sign-in.
	 * **Design:** Encapsulation — read-only.
	 */
	public get userId(): string {
		return this._state.userId;
	}

	/**
	 * The state to store or show.
	 *
	 * **How to use:** `identity.snapshot`.
	 * **Where to use:** repositories and the account page's response.
	 * **Design:** Encapsulation — an immutable copy.
	 */
	public get snapshot(): SocialIdentityState {
		return this._state;
	}

	/**
	 * Records a sign-in through this identity and refreshes what the provider says about the person.
	 *
	 * **How to use:** `identity.recordSignIn(profile, now); await identities.save(identity);`.
	 * **Where to use:** completing a `SIGN_IN` attempt.
	 * **Design:** Encapsulation — the only way the reported fields change.
	 */
	public recordSignIn(profile: SocialProfile, now: number): void {
		this._state = { ...this._state, email: profile.email, emailVerified: profile.emailVerified, displayName: profile.name, lastSignInAt: now };
	}
}

/** What the linking rule needs to know about the product account an email belongs to. */
export interface LinkCandidateAccount {
	readonly email: string;
	readonly emailVerified: boolean;
}

/**
 * Whether a sign-in from an identity nobody has linked yet may link itself to the account with the same email
 * (decision A2): only when **both** sides verified that email. An unverified provider email would let anyone who can
 * type someone's address at a careless provider take over their account; an unverified account email would let a
 * squatter's account capture the real owner's provider. Otherwise the person signs in first and links from the
 * account page.
 *
 * **How to use:** `if (mayLinkByEmail(profile, account)) identities.add(SocialIdentity.link({ id, userId: account.id, profile }, now));`.
 * **Where to use:** the product's `SIGN_IN` callback, after the `(provider, subject)` lookup found nothing.
 * **Design:** SRP — the one account-takeover rule, in one place; pure, so it is tested exhaustively.
 */
export function mayLinkByEmail(profile: SocialProfile, account: LinkCandidateAccount | null): boolean {
	return account !== null && profile.email !== null && profile.emailVerified && account.emailVerified && profile.email.toLowerCase() === account.email.toLowerCase();
}
