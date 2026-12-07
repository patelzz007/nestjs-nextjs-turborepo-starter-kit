# `@kit/notifications`

The rules a multi-channel notification engine applies, without the engine's storage or the product's catalogue. Whether a channel reaches a person (mandatory lock → tenant override → platform preference → the product's default); when a held notification may go (quiet hours, in the person's own IANA time zone) and when the digest goes (08:00 local, daily or Mondays, correct across daylight-saving changes); what an SMS costs (GSM-7 / UCS-2 segments), where it may go (a country allow-list) and how many may go (daily caps per number and per tenant, failing closed); the key a destination is stored and looked up by (never the address); and what one provider answer means for its delivery (sent, provider off, dead destination, retry while attempts remain, failed).

| | |
|---|---|
| **Runtime** | Node (`node:crypto` for destination keys) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles (server-only kit) |

## Public exports

| Export | What it gives |
|---|---|
| `ChannelPreferences<Category, Channel>` with `ChannelPolicy`, `StoredChannelPreference`, `PLATFORM_PREFERENCE_KEY` | `isEnabled`, `isLocked`, `mandatoryChannels`, `isInterruptive` over the product's own category and channel unions |
| `quietHoursRelease`, `nextDigestAt`, `localClock`, `isInWindow`, `QuietHours`, `DigestFrequency`, `DEFAULT_QUIET_START_MINUTE` / `END` (22:00–07:00), `DIGEST_LOCAL_HOUR` | Timing in the person's clock |
| `countSmsSegments`, `isAllowedSmsCountry` | SMS cost and destination rules |
| `SmsDailyCaps`, `SMS_CAP_WINDOW_MS` | The SMS pumping defence over `@kit/rate-limit`'s `RateLimiter` port |
| `destinationHash` | SHA-256 of the normalized address |
| `channelDeliveryOutcome`, `ChannelDeliveryOutcome` | One `ChannelSendResult` (`@kit/core`) → the delivery's next state |

## What the product supplies

| Piece | Why it is the product's |
|---|---|
| Its categories and channels, and the `ChannelPolicy` (what is locked, what starts on, what interrupts) | Which notices a product sends, and which may never be switched off, are its own |
| The notification types, their renderings and email templates | Content is the product's |
| The stores (notifications, deliveries, preferences, schedules, suppressions, devices) and the transaction | One database and one unit of work belong to the application (R3) |
| The fan-out and the delivery workers | They orchestrate the product's stores, queues and providers around these rules |
| The limiter, the cap limits and the limiter policy names | Set per deployment |

## Using it

```ts
import { ChannelPreferences, quietHoursRelease, SmsDailyCaps, channelDeliveryOutcome } from "@kit/notifications";

const preferences = new ChannelPreferences<Category, Channel>({ mandatoryChannels, defaultEnabled, interruptiveChannels: ["PUSH", "SMS"] });
if (!preferences.isEnabled(stored, tenantId, category, channel)) suppress("preference");
const heldUntil = preferences.isInterruptive(channel) ? quietHoursRelease(now, quietHours) : null;
const outcome = channelDeliveryOutcome(await sender.send(message), attempt, MAX_ATTEMPTS);
```

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11); the caps are tested against `@kit/rate-limit`'s real in-memory limiter. The fan-out and delivery workers are tested in the application that owns them.
