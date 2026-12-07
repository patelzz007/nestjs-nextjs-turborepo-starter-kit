# `@kit/sms`

The provider-neutral SMS layer: the `SmsSender` port and its outcomes, a switched-off sender, and a local preview
sender. Providers are kits of their own ([`@kit/twilio`](../twilio/README.md)).

|                         |                                                              |
| ----------------------- | ------------------------------------------------------------ |
| **Runtime**             | Any (no Node APIs)                                           |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies**        | `@kit/core` (`ChannelSendResult`), `@kit/email` (the preview's transport) |
| **Forbidden consumers** | None                                                         |

## Use

```ts
const sms: SmsSender = deployed ? new TwilioSmsSender(twilio, settings) : new MailpitSmsSender(mailpitTransport, "noreply@acme.test");
const outcome = await sms.send({ deliveryId, to: "+60123456789", text: "Your code is 123456" });
switch (outcome.kind) { case "sent": …; case "invalid-destination": …; case "failed": if (outcome.retryable) …; case "disabled": … }
```

| Export | What it is |
| --- | --- |
| `SmsSender` | The port: `provider`, `live`, `send(message)`; never rejects for a provider failure |
| `DisabledSmsSender` | The channel switched off: answers `disabled` (Null Object) |
| `MailpitSmsSender` | Development: each SMS lands in a local inbox as an email to `<e164>@sms.localhost` (`MAILPIT_SMS_DOMAIN`) |
| `SmsMessage`, `ChannelSendResult` | The message and the outcome |

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11).
