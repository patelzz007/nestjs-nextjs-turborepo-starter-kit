// ============================================
// sms-daily-caps.ts — the SMS pumping defence: a daily cap per number and per tenant
// ============================================
// Each SMS costs money and an attacker who can trigger them (sign-up codes, invites) can run up a bill
// to premium numbers. Two daily sliding-window caps on the shared limiter, both failing CLOSED: a
// limiter outage stops texts rather than lets them all through.

import type { RateLimiter } from "@kit/rate-limit";

const MS_PER_DAY = 86_400_000;
/** The caps are daily. */
export const SMS_CAP_WINDOW_MS = MS_PER_DAY;
/** Each SMS uses one unit of a cap. */
const ONE_SMS = 1;

/** The two caps and the limiter policy names they are counted under. */
export interface SmsDailyCapSettings {
	/** Most SMS one destination may receive per day. */
	readonly perRecipientDailyLimit: number;
	/** Most SMS one tenant may send per day. */
	readonly perTenantDailyLimit: number;
	/** Policy name of the per-destination cap (shows in the limiter's metrics and admin pages). */
	readonly recipientPolicyName: string;
	/** Policy name of the per-tenant cap. */
	readonly tenantPolicyName: string;
}

/**
 * Counts one SMS against the per-destination cap and, for a tenant's SMS, the per-tenant cap.
 *
 * **Design:** a small service over the `RateLimiter` port (dependency inversion); the limits and names are
 * injected so each product sets its own.
 *
 * **How to use:** `const caps = new SmsDailyCaps(limiter, settings);` then
 * `if (!(await caps.allow(destinationHash(phone), tenantId))) suppress("cap")`.
 *
 * **Where to use:** in the fan-out, after the number passed the country allow-list and the suppression list.
 */
export class SmsDailyCaps {
	private readonly _limiter: RateLimiter;
	private readonly _settings: SmsDailyCapSettings;

	/**
	 * Binds the limiter and the caps.
	 *
	 * **Design:** constructor injection.
	 *
	 * **How to use:** `new SmsDailyCaps(limiter, { perRecipientDailyLimit, perTenantDailyLimit, recipientPolicyName, tenantPolicyName })`.
	 *
	 * **Where to use:** where the fan-out is wired, once per process.
	 */
	public constructor(limiter: RateLimiter, settings: SmsDailyCapSettings) {
		this._limiter = limiter;
		this._settings = settings;
	}

	/**
	 * Whether one more SMS to `destinationKey` (and from `tenantId`) is within today's caps; counts it when it is.
	 * The tenant cap is only consulted once the destination cap allowed the SMS.
	 *
	 * **Design:** fail-closed check-and-count on the shared limiter, cheapest refusal first.
	 *
	 * **How to use:** `await caps.allow(destinationHash(phone), notification.tenantId)`.
	 *
	 * **Where to use:** immediately before an SMS delivery is queued.
	 */
	public async allow(destinationKey: string, tenantId: string | null): Promise<boolean> {
		const perRecipient = await this._limiter.consume({
			policyName: this._settings.recipientPolicyName,
			rule: { algorithm: "sliding-window", limit: this._settings.perRecipientDailyLimit, windowMs: SMS_CAP_WINDOW_MS, penalty: null },
			subject: { kind: "destination", id: destinationKey },
			cost: ONE_SMS,
			failMode: "closed",
		});
		if (!perRecipient.allowed) {
			return false;
		}
		if (tenantId === null) {
			return true;
		}
		const perTenant = await this._limiter.consume({
			policyName: this._settings.tenantPolicyName,
			rule: { algorithm: "sliding-window", limit: this._settings.perTenantDailyLimit, windowMs: SMS_CAP_WINDOW_MS, penalty: null },
			subject: { kind: "tenant", id: tenantId },
			cost: ONE_SMS,
			failMode: "closed",
		});
		return perTenant.allowed;
	}
}
