# `@kit/email`

The provider-neutral email layer: the transport port and its errors, a responsive base template whose building blocks
escape everything, an overridable theme, RFC 8058 one-click unsubscribe headers, and a starter template to copy when
designing your own, plus a Mailpit transport for local development. Product templates stay in the product; hosted
providers live in their own kits (`@kit/resend`).

|                         |                                                                        |
| ----------------------- | ---------------------------------------------------------------------- |
| **Runtime**             | Any (no Node APIs); `@kit/email/contracts` is plain Zod                |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)           |
| **Dependencies**        | Peer `zod` only                                                         |
| **Forbidden consumers** | None                                                                    |

## Use

```ts
class WelcomeEmail extends BaseEmailTemplate<WelcomeProps> {
	public readonly key = "welcome";
	public readonly propsSchema = WelcomePropsSchema;
	public readonly subject = "Welcome aboard";
	protected readonly accent: EmailAccent = "indigo";
	protected readonly eyebrow = "Welcome";
	protected readonly heading = "Your account is ready";
	public getPreviewText(): string { return "Three steps to get started."; }
	public renderBodyHtml(): string { return this.paragraph(`Hi ${this.props.name}`); } // escaped
	public renderBodyText(): string { return `Hi ${this.props.name}`; }
	protected override get theme(): EmailTheme { return MY_BRAND_THEME; } // optional
}

const email = new WelcomeEmail(props);
const html = email.renderHtml(context); // context: { appName, appUrl, supportEmail? }
const text = email.renderText(context);
await transport.deliver({ …, html, text, headers: listUnsubscribeHeaders(email.unsubscribeLinks()) });
```

`StarterEmailTemplate` (in `src/starter-email.template.ts`) uses most building blocks: copy it as the start of a new
template.

## What it holds

| Export | What it is |
| --- | --- |
| `BaseEmailTemplate<TProps>` | The shell (header, eyebrow, heading, CTA, footer, preheader, dark mode, plain-text twin) and the blocks: `paragraph`, `note`, `link`, `detailsCard`, `highlight`, `callout`, `steps`, `otpCodeBlock`, `ctaButton`, `ctaInBody`, `linkBlock`, `buildUrl`, `escape`, `strong` |
| `EmailTheme`, `DEFAULT_EMAIL_THEME`, `accentPalettesFor` | The colours; the brand tone of the palettes follows `theme.brand` |
| `EmailTransport`, `EmailTransportError`, `OutboundEmail`, `EmailDeliveryReceipt` | The port a provider kit implements; errors are `transient`, `rejected` or `rate-limited` |
| `MailpitEmailTransport` | A local Mailpit inbox for development (`deliver`, `isReachable`; `fetch` injectable; never where real recipients exist: Mailpit has no idempotency keys) |
| `listUnsubscribeHeaders` | The RFC 8058 `List-Unsubscribe` and `List-Unsubscribe-Post` headers |
| `EmailRenderContextSchema`, `EmailCtaSchema`, `EmailAccentSchema`, `Mailpit*Schema` | Zod contracts (`@kit/email/contracts`) |

Retries live with the provider: `@kit/resend`'s call policy retries a transient failure (exponential back-off with
jitter, configurable). A product with its own job queue may turn those off and retry there instead (the starter's API
does, so one failed attempt is one recorded attempt). There is no "disabled" transport: a product that only logs
emails decides that before choosing a transport.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11).
