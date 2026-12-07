// ============================================
// channel-preferences.ts — whether one channel of one category reaches a person
// ============================================
// The product owns its categories and channels; the kit owns the resolution order:
// mandatory lock → tenant override → platform preference → the product's default.

/** The tenant key of a preference that applies everywhere (not to one tenant). */
export const PLATFORM_PREFERENCE_KEY = "platform";

/** One stored preference row: `tenantKey` is {@link PLATFORM_PREFERENCE_KEY} or a tenant id. */
export interface StoredChannelPreference<Category extends string, Channel extends string> {
	readonly tenantKey: string;
	readonly category: Category;
	readonly channel: Channel;
	readonly enabled: boolean;
}

/** What the product decides about its own categories and channels. */
export interface ChannelPolicy<Category extends string, Channel extends string> {
	/**
	 * Channels a category is always sent on, whatever the person's preferences say (security notices, say).
	 *
	 * **Design:** port method (strategy): the lock list is the product's.
	 */
	mandatoryChannels(category: Category): readonly Channel[];
	/**
	 * A new person's default for one channel of one category (marketing off until consent, say).
	 *
	 * **Design:** port method (strategy): the defaults are the product's.
	 */
	defaultEnabled(category: Category, channel: Channel): boolean;
	/** Channels that interrupt (a buzz, a text): the ones quiet hours hold back. */
	readonly interruptiveChannels: readonly Channel[];
}

/**
 * Resolves a person's channel choices against the product's policy.
 *
 * **Design:** policy object (strategy pattern) — generic over the product's own category and channel unions, so
 * the resolution order is written once and a product only states its rules (open/closed).
 *
 * **How to use:** `const preferences = new ChannelPreferences<Category, Channel>(policy);` then
 * `preferences.isEnabled(stored, tenantId, category, channel)`.
 *
 * **Where to use:** in the fan-out (may this channel go?), the preferences screen (is it on? is it locked?), and
 * an unsubscribe flow (may this category's email be switched off?).
 */
export class ChannelPreferences<Category extends string, Channel extends string> {
	private readonly _policy: ChannelPolicy<Category, Channel>;

	/**
	 * Binds the product's policy.
	 *
	 * **Design:** constructor injection of the strategy.
	 *
	 * **How to use:** `new ChannelPreferences(policy)`, once per process (it keeps no state).
	 *
	 * **Where to use:** where the product declares its notification rules.
	 */
	public constructor(policy: ChannelPolicy<Category, Channel>) {
		this._policy = policy;
	}

	/**
	 * The channels `category` is always sent on.
	 *
	 * **Design:** delegation to the policy, so callers need only this object.
	 *
	 * **How to use:** `preferences.mandatoryChannels("SECURITY")`.
	 *
	 * **Where to use:** to show which switches are locked, and to drop changes to them.
	 */
	public mandatoryChannels(category: Category): readonly Channel[] {
		return this._policy.mandatoryChannels(category);
	}

	/**
	 * Whether `channel` is locked on for `category`.
	 *
	 * **Design:** convenience query over {@link mandatoryChannels}.
	 *
	 * **How to use:** `if (preferences.isLocked(category, "EMAIL")) refuse()`.
	 *
	 * **Where to use:** before accepting a preference change or an unsubscribe.
	 */
	public isLocked(category: Category, channel: Channel): boolean {
		return this._policy.mandatoryChannels(category).includes(channel);
	}

	/**
	 * Whether `channel` of `category` reaches the person: mandatory lock → tenant override → platform preference →
	 * the product's default. The lock always wins.
	 *
	 * **Design:** chain of fallbacks, most specific first.
	 *
	 * **How to use:** `preferences.isEnabled(await store.preferences(userId), notification.tenantId, category, channel)`.
	 *
	 * **Where to use:** in the fan-out before a channel is planned, and when the preferences screen is drawn.
	 */
	public isEnabled(preferences: readonly StoredChannelPreference<Category, Channel>[], tenantId: string | null, category: Category, channel: Channel): boolean {
		if (this.isLocked(category, channel)) {
			return true;
		}
		const tenantOverride = tenantId === null ? undefined : findPreference(preferences, tenantId, category, channel);
		if (tenantOverride !== undefined) {
			return tenantOverride.enabled;
		}
		return findPreference(preferences, PLATFORM_PREFERENCE_KEY, category, channel)?.enabled ?? this._policy.defaultEnabled(category, channel);
	}

	/**
	 * Whether `channel` interrupts (and so waits out quiet hours).
	 *
	 * **Design:** delegation to the policy's list.
	 *
	 * **How to use:** `const held = urgency === "normal" && preferences.isInterruptive(channel)`.
	 *
	 * **Where to use:** in the fan-out, before quiet hours are applied.
	 */
	public isInterruptive(channel: Channel): boolean {
		return this._policy.interruptiveChannels.includes(channel);
	}
}

/**
 * The stored preference for one tenant key, category and channel.
 *
 * **Design:** linear scan — a person has at most categories × channels × tenants rows.
 */
function findPreference<Category extends string, Channel extends string>(
	preferences: readonly StoredChannelPreference<Category, Channel>[],
	tenantKey: string,
	category: Category,
	channel: Channel,
): StoredChannelPreference<Category, Channel> | undefined {
	return preferences.find(
		(preference: StoredChannelPreference<Category, Channel>): boolean =>
			preference.tenantKey === tenantKey && preference.category === category && preference.channel === channel,
	);
}
