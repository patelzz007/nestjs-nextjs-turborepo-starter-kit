import { routinePoller, runtime, tables, type SystemOperationGroup } from "./definition";

/** The integration contexts' RLS-bypassing operations: payments, inbound and outbound webhooks, GitHub (A-11). */
export const INTEGRATIONS_SYSTEM_OPERATIONS = {
	"github.webhook.subscriptions": runtime(
		"Read and change which repositories have live updates (bypass-only github_webhook_subscriptions) — only after the caller's GITHUB_PULL_REQUEST check",
		tables("GithubWebhookSubscription"),
	),
	"github.webhook.deliveries": runtime(
		"Record a GitHub webhook delivery and announce its change (bypass-only github_webhook_deliveries) — only after the delivery's signature is verified; also prunes old deliveries",
		tables("GithubWebhookDelivery"),
	),
	"seed.github_link.carry": runtime("Export or import the superadmin GitHub account link across a baseline reset, ciphertext unchanged", tables("GithubAccountLink", "User")),
	"webhooks.inbound.record": runtime(
		"Log a webhook a provider sent (bypass-only ReceivedWebhook, ADR 081): record a refused request, claim a verified delivery by its id, record its outcome — before and after its owning context's own operation; also prunes rows past the retention",
		tables("ReceivedWebhook"),
	),
	"webhooks.inbound.read": runtime(
		"Read the received-webhook log for the admin viewer (bypass-only ReceivedWebhook, ADR 081) — only after the AUDIT_LOG permission check",
		tables("ReceivedWebhook"),
	),
	"webhooks.outbound.sweep": routinePoller(
		"Outgoing webhooks (ADR 082), every few seconds: fan new events out to the subscribed active endpoints of their tenant (one delivery each) and claim the deliveries that are due",
		tables("WebhookEvent", "WebhookEndpoint", "WebhookDelivery"),
	),
	"webhooks.outbound.deliver": runtime(
		"Outgoing webhooks (ADR 082): send one delivery — read its event and endpoint, record the attempt, move the endpoint's failure count, and when it turns itself off tell the tenant's owners",
		tables("WebhookDelivery", "WebhookEvent", "WebhookEndpoint", "Tenant", "Membership", "Notification"),
	),
	"webhooks.outbound.retention": runtime(
		"Outgoing webhooks (ADR 082), daily: purge events past the retention window with their deliveries",
		tables("WebhookEvent", "WebhookDelivery"),
	),
	"payments.intent.create": runtime(
		"A tenant's owner or manager asks for a payment (after the route's merchant:manage_payments check): the payment, its checkout event, the idempotent replay lookup",
		tables("PaymentIntent", "PaymentEvent", "Tenant"),
	),
	"payments.callback.apply": runtime(
		"A gateway's callback, after its signature was verified: find the payment by the gateway's id, apply the status, record the event",
		tables("PaymentIntent", "PaymentEvent"),
	),
	"payments.reconcile": runtime("Job: ask the gateway about payments still pending after a while, and apply what it says", tables("PaymentIntent", "PaymentEvent")),
	"payments.refund": runtime("A tenant's owner or manager refunds a paid payment (after the route's merchant:manage_payments check)", tables("PaymentIntent", "PaymentEvent")),
} satisfies SystemOperationGroup;
