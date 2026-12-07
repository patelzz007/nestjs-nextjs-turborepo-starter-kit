import { jsonAnswer, scriptedHttpClient } from "@kit/effect/testing";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { RESEND_BASE_URL, ResendClient, resendEndpoint, ResendOptionsSchema, type ResendApi, type ResendProgram } from "../index";

const OPTIONS = { apiKey: "re_key", retry: { attempts: 0, baseDelayMs: 1 } };
const ID = { id: "obj/1", object: "email" };
const DELETED = { object: "domain", id: "d_1", deleted: true };
const EMAIL = { id: "em_1", object: "email", from: "a@acme.test", to: ["b@example.com"], subject: "Hi", created_at: "2026-12-04", last_event: "delivered" };
const RECEIVED = { id: "rc_1", from: "c@example.com", to: ["support@acme.test"], subject: "Help", created_at: "2026-12-04" };
const ATTACHMENT = { id: "at_1", filename: "a.pdf", content_type: "application/pdf", size: 10, download_url: "https://cdn.resend.test/a", expires_at: null };
const DOMAIN = {
	id: "d_1",
	name: "mail.acme.test",
	status: "pending",
	region: "us-east-1",
	records: [{ record: "SPF", name: "send", type: "MX", value: "feedback-smtp.resend.com", priority: 10, ttl: "Auto", status: "pending" }],
};
const API_KEY = { id: "k_1", name: "staging", token: "re_token" };
const CONTACT = { id: "c_1", email: "sam@example.com", first_name: "Sam", unsubscribed: false };
const SEGMENT = { id: "s_1", name: "Active" };
const TOPIC = { id: "t_1", name: "News", default_subscription: "opt_in" };
const CONTACT_TOPIC = { id: "t_1", name: "News", subscription: "opt_out" };
const BROADCAST = { id: "b_1", name: "Launch", status: "draft", segment_id: "s_1" };
const TEMPLATE = { id: "tp_1", name: "Welcome", alias: "welcome", status: "draft" };
const SUPPRESSION = { id: "sp_1", email: "x@example.com", reason: "bounce" };
const WEBHOOK = { id: "wh_1", endpoint: "https://api.acme.test/hooks/resend", events: ["email.delivered"], status: "enabled", signing_secret: "whsec_abc" };
const DELIVERY = { id: "ev_1", type: "email.delivered", status: "succeeded" };
const ATTEMPT = { id: "ta_1", status: "failed", response_status_code: 500 };
const SEND = { from: "a@acme.test", to: "b@example.com", subject: "Hi", html: "<p>Hi</p>" };

/** Resend's list answer of one item. */
const LIST = (item: object): object => ({ object: "list", has_more: true, data: [item] });
/** The kit's reading of {@link LIST}. */
const PAGE = (item: object): object => ({ items: [item], hasMore: true });

/** An acknowledged operation's program, answering `undefined` so it fits the table's one call type. */
const acknowledged = (program: ResendProgram<void>): ResendProgram<undefined> => Effect.as(program, undefined);

/** One operation: what it is called with, what Resend answers, the request it must send and what it reads. */
interface OperationCase {
	readonly name: string;
	readonly call: (api: ResendApi) => ResendProgram<object | undefined>;
	readonly method: string;
	readonly path: string;
	readonly answer: object;
	readonly result: object | undefined;
	readonly body?: object;
	readonly status?: number;
}

/** Builds a case whose answer is read back unchanged. */
function same(name: string, call: OperationCase["call"], method: string, path: string, answer: object, body?: object): OperationCase {
	return { name, call, method, path, answer, result: answer, ...(body === undefined ? {} : { body }) };
}

/** Builds a list case. */
function listed(name: string, call: OperationCase["call"], path: string, item: object): OperationCase {
	return { name, call, method: "GET", path, answer: LIST(item), result: PAGE(item) };
}

const CASES: readonly OperationCase[] = [
	// Emails
	same("sendEmail", (api) => api.sendEmail(SEND), "POST", "/emails", ID, SEND),
	same("sendBatch", (api) => api.sendBatch([SEND]), "POST", "/emails/batch", { data: [ID] }, [SEND]),
	same("getEmail", (api) => api.getEmail("em/1"), "GET", "/emails/em%2F1", EMAIL),
	same("rescheduleEmail", (api) => api.rescheduleEmail("em_1", "2026-12-24T09:00:00Z"), "PATCH", "/emails/em_1", ID, { scheduled_at: "2026-12-24T09:00:00Z" }),
	same("cancelEmail", (api) => api.cancelEmail("em_1"), "POST", "/emails/em_1/cancel", ID),
	listed("listEmails", (api) => api.listEmails({ limit: 1, after: "em_0" }), "/emails?limit=1&after=em_0", EMAIL),
	listed("listEmailAttachments", (api) => api.listEmailAttachments("em_1"), "/emails/em_1/attachments", ATTACHMENT),
	same("getEmailAttachment", (api) => api.getEmailAttachment("em_1", "at_1"), "GET", "/emails/em_1/attachments/at_1", ATTACHMENT),
	listed("listReceivedEmails", (api) => api.listReceivedEmails({ to: "support@acme.test" }), "/emails/receiving?to=support%40acme.test", RECEIVED),
	same("getReceivedEmail", (api) => api.getReceivedEmail("rc_1"), "GET", "/emails/receiving/rc_1", RECEIVED),
	listed("listReceivedEmailAttachments", (api) => api.listReceivedEmailAttachments("rc_1"), "/emails/receiving/rc_1/attachments", ATTACHMENT),
	same("getReceivedEmailAttachment", (api) => api.getReceivedEmailAttachment("rc_1", "at_1"), "GET", "/emails/receiving/rc_1/attachments/at_1", ATTACHMENT),
	// Domains
	same("createDomain", (api) => api.createDomain({ name: "mail.acme.test" }), "POST", "/domains", DOMAIN, { name: "mail.acme.test" }),
	listed("listDomains", (api) => api.listDomains(), "/domains", DOMAIN),
	same("getDomain", (api) => api.getDomain("d_1"), "GET", "/domains/d_1", DOMAIN),
	same("updateDomain", (api) => api.updateDomain("d_1", { tls: "enforced" }), "PATCH", "/domains/d_1", ID, { tls: "enforced" }),
	same("verifyDomain", (api) => api.verifyDomain("d_1"), "POST", "/domains/d_1/verify", ID),
	same("deleteDomain", (api) => api.deleteDomain("d_1"), "DELETE", "/domains/d_1", DELETED),
	// API keys
	same("createApiKey", (api) => api.createApiKey({ name: "staging", permission: "sending_access" }), "POST", "/api-keys", API_KEY, {
		name: "staging",
		permission: "sending_access",
	}),
	listed("listApiKeys", (api) => api.listApiKeys(), "/api-keys", API_KEY),
	same("renameApiKey", (api) => api.renameApiKey("k_1", "production"), "PATCH", "/api-keys/k_1", ID, { name: "production" }),
	{ name: "deleteApiKey", call: (api) => acknowledged(api.deleteApiKey("k_1")), method: "DELETE", path: "/api-keys/k_1", answer: {}, status: 200, result: undefined },
	// Contacts
	same("createContact", (api) => api.createContact({ email: "sam@example.com" }), "POST", "/contacts", ID, { email: "sam@example.com" }),
	listed("listContacts", (api) => api.listContacts(), "/contacts", CONTACT),
	same("getContact", (api) => api.getContact("sam@example.com"), "GET", "/contacts/sam%40example.com", CONTACT),
	same("updateContact", (api) => api.updateContact("c_1", { unsubscribed: true }), "PATCH", "/contacts/c_1", ID, { unsubscribed: true }),
	same("deleteContact", (api) => api.deleteContact("c_1"), "DELETE", "/contacts/c_1", DELETED),
	same("addContactToSegment", (api) => api.addContactToSegment("c_1", "s_1"), "POST", "/contacts/c_1/segments/s_1", ID),
	listed("listContactSegments", (api) => api.listContactSegments("c_1"), "/contacts/c_1/segments", SEGMENT),
	same("removeContactFromSegment", (api) => api.removeContactFromSegment("c_1", "s_1"), "DELETE", "/contacts/c_1/segments/s_1", DELETED),
	listed("getContactTopics", (api) => api.getContactTopics("c_1"), "/contacts/c_1/topics", CONTACT_TOPIC),
	same("updateContactTopics", (api) => api.updateContactTopics("c_1", [{ id: "t_1", subscription: "opt_out" }]), "PATCH", "/contacts/c_1/topics", ID, [
		{ id: "t_1", subscription: "opt_out" },
	]),
	// Segments
	same("createSegment", (api) => api.createSegment("Active"), "POST", "/segments", ID, { name: "Active" }),
	listed("listSegments", (api) => api.listSegments(), "/segments", SEGMENT),
	same("getSegment", (api) => api.getSegment("s_1"), "GET", "/segments/s_1", SEGMENT),
	same("renameSegment", (api) => api.renameSegment("s_1", "Churned"), "PATCH", "/segments/s_1", ID, { name: "Churned" }),
	same("deleteSegment", (api) => api.deleteSegment("s_1"), "DELETE", "/segments/s_1", DELETED),
	listed("listSegmentContacts", (api) => api.listSegmentContacts("s_1"), "/segments/s_1/contacts", CONTACT),
	// Topics
	same("createTopic", (api) => api.createTopic({ name: "News" }), "POST", "/topics", ID, { name: "News" }),
	listed("listTopics", (api) => api.listTopics(), "/topics", TOPIC),
	same("getTopic", (api) => api.getTopic("t_1"), "GET", "/topics/t_1", TOPIC),
	same("updateTopic", (api) => api.updateTopic("t_1", { name: "Updates" }), "PATCH", "/topics/t_1", ID, { name: "Updates" }),
	same("deleteTopic", (api) => api.deleteTopic("t_1"), "DELETE", "/topics/t_1", DELETED),
	// Broadcasts
	same("createBroadcast", (api) => api.createBroadcast({ segment_id: "s_1", from: "a@acme.test", subject: "Launch" }), "POST", "/broadcasts", ID, {
		segment_id: "s_1",
		from: "a@acme.test",
		subject: "Launch",
	}),
	listed("listBroadcasts", (api) => api.listBroadcasts(), "/broadcasts", BROADCAST),
	same("getBroadcast", (api) => api.getBroadcast("b_1"), "GET", "/broadcasts/b_1", BROADCAST),
	same("updateBroadcast", (api) => api.updateBroadcast("b_1", { subject: "Live" }), "PATCH", "/broadcasts/b_1", ID, { subject: "Live" }),
	same("sendBroadcast", (api) => api.sendBroadcast("b_1"), "POST", "/broadcasts/b_1/send", ID),
	same("cancelBroadcast", (api) => api.cancelBroadcast("b_1"), "POST", "/broadcasts/b_1/cancel", ID),
	same("deleteBroadcast", (api) => api.deleteBroadcast("b_1"), "DELETE", "/broadcasts/b_1", DELETED),
	same("duplicateBroadcast", (api) => api.duplicateBroadcast("b_1"), "POST", "/broadcasts/b_1/duplicate", ID),
	// Templates
	same("createTemplate", (api) => api.createTemplate({ name: "Welcome", html: "<p>{{{name}}}</p>" }), "POST", "/templates", ID, {
		name: "Welcome",
		html: "<p>{{{name}}}</p>",
	}),
	listed("listTemplates", (api) => api.listTemplates({ limit: 20 }), "/templates?limit=20", TEMPLATE),
	same("getTemplate", (api) => api.getTemplate("welcome"), "GET", "/templates/welcome", TEMPLATE),
	same("updateTemplate", (api) => api.updateTemplate("tp_1", { name: "Hello", html: "<p>Hi</p>" }), "PATCH", "/templates/tp_1", ID, { name: "Hello", html: "<p>Hi</p>" }),
	same("deleteTemplate", (api) => api.deleteTemplate("tp_1"), "DELETE", "/templates/tp_1", DELETED),
	same("publishTemplate", (api) => api.publishTemplate("tp_1"), "POST", "/templates/tp_1/publish", ID),
	same("duplicateTemplate", (api) => api.duplicateTemplate("tp_1"), "POST", "/templates/tp_1/duplicate", ID),
	// Suppressions
	same("addSuppression", (api) => api.addSuppression("x@example.com"), "POST", "/suppressions", ID, { email: "x@example.com" }),
	{
		name: "addSuppressions",
		call: (api) => api.addSuppressions(["x@example.com"]),
		method: "POST",
		path: "/suppressions/batch/add",
		answer: LIST(ID),
		result: PAGE(ID),
		body: { emails: ["x@example.com"] },
	},
	listed("listSuppressions", (api) => api.listSuppressions(), "/suppressions", SUPPRESSION),
	same("getSuppression", (api) => api.getSuppression("sp_1"), "GET", "/suppressions/sp_1", SUPPRESSION),
	same("removeSuppression", (api) => api.removeSuppression("sp_1"), "DELETE", "/suppressions/sp_1", DELETED),
	{
		name: "removeSuppressions",
		call: (api) => api.removeSuppressions(["sp_1"]),
		method: "POST",
		path: "/suppressions/batch/remove",
		answer: { object: "list", data: [ID] },
		result: { items: [ID], hasMore: false },
		body: { ids: ["sp_1"] },
	},
	// Webhooks
	same("createWebhook", (api) => api.createWebhook({ endpoint: WEBHOOK.endpoint, events: ["email.delivered"] }), "POST", "/webhooks", WEBHOOK, {
		endpoint: WEBHOOK.endpoint,
		events: ["email.delivered"],
	}),
	listed("listWebhooks", (api) => api.listWebhooks(), "/webhooks", WEBHOOK),
	same("getWebhook", (api) => api.getWebhook("wh_1"), "GET", "/webhooks/wh_1", WEBHOOK),
	same("updateWebhook", (api) => api.updateWebhook("wh_1", { status: "disabled" }), "PATCH", "/webhooks/wh_1", ID, { status: "disabled" }),
	same("deleteWebhook", (api) => api.deleteWebhook("wh_1"), "DELETE", "/webhooks/wh_1", DELETED),
	same("rotateWebhookSecret", (api) => api.rotateWebhookSecret("wh_1"), "POST", "/webhooks/wh_1/signing-secret/rotate", WEBHOOK),
	listed("listWebhookEvents", (api) => api.listWebhookEvents("wh_1"), "/webhooks/wh_1/events", DELIVERY),
	same("getWebhookEvent", (api) => api.getWebhookEvent("wh_1", "ev_1"), "GET", "/webhooks/wh_1/events/ev_1", DELIVERY),
	listed("listWebhookEventAttempts", (api) => api.listWebhookEventAttempts("wh_1", "ev_1"), "/webhooks/wh_1/events/ev_1/attempts", ATTEMPT),
	same("replayWebhookEvent", (api) => api.replayWebhookEvent("wh_1", "ev_1"), "POST", "/webhooks/wh_1/events/ev_1/replay", ID),
];

/** A recorded JSON body as a value. */
function bodyOf(text: string | null): z.output<ReturnType<typeof z.json>> | undefined {
	return text === null ? undefined : z.json().parse(JSON.parse(text));
}

describe("ResendApi", () => {
	it.each(CASES)("$name sends $method $path and reads the answer", async ({ call, method, path, answer, result, body, status }) => {
		const script = scriptedHttpClient([jsonAnswer(answer, status)]);
		const client = new ResendClient(OPTIONS, script.layer);
		await expect(client.run(call)).resolves.toStrictEqual(result);
		const [sent] = script.requests;
		expect({ method: sent?.method, url: sent?.url }).toStrictEqual({ method, url: `${RESEND_BASE_URL}${path}` });
		expect(bodyOf(sent?.body ?? null)).toStrictEqual(body);
		expect(sent?.headers.authorization).toBe("Bearer re_key");
		await client.dispose();
	});

	it("covers every operation the API class offers", () => {
		const offered = Object.getOwnPropertyNames(Object.getPrototypeOf(new ResendClient(OPTIONS).api)).filter((name) => name !== "constructor");
		expect(CASES.map((operation) => operation.name).sort()).toStrictEqual(offered.sort());
	});

	it("sends an idempotency key with a send or a batch, and a schedule with a broadcast", async () => {
		const script = scriptedHttpClient([jsonAnswer(ID), jsonAnswer({ data: [ID] }), jsonAnswer(ID)]);
		const client = new ResendClient(OPTIONS, script.layer);
		await client.run((api) => api.sendEmail(SEND, "email-log/1"));
		await client.run((api) => api.sendBatch([SEND], "batch/1"));
		await client.run((api) => api.sendBroadcast("b_1", "in 1 hour"));
		const [email, batch, broadcast] = script.requests;
		expect([email?.headers["idempotency-key"], batch?.headers["idempotency-key"]]).toStrictEqual(["email-log/1", "batch/1"]);
		expect(bodyOf(broadcast?.body ?? null)).toStrictEqual({ scheduled_at: "in 1 hour" });
	});

	it("rejects a vendor failure as a VendorCallFailure naming Resend and the operation", async () => {
		const client = new ResendClient(OPTIONS, scriptedHttpClient([jsonAnswer({ name: "not_found", message: "Email not found" }, 404)]).layer);
		await expect(client.run((api) => api.getEmail("missing"))).rejects.toMatchObject({
			code: "VENDOR_REJECTED",
			details: { vendor: "resend", operation: "getEmail", status: 404 },
		});
	});
});

describe("Resend options", () => {
	it("refuse a blank key and fill the call policy defaults", () => {
		expect(ResendOptionsSchema.safeParse({ apiKey: "" }).success).toBe(false);
		const options = ResendOptionsSchema.parse({ apiKey: "k" });
		expect(options.retry.attempts).toBeGreaterThan(0);
		expect(resendEndpoint(options)).toStrictEqual({ baseUrl: RESEND_BASE_URL, headers: { authorization: "Bearer k", accept: "application/json" } });
	});
});
