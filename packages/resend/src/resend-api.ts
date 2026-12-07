import { VendorApi, withJsonBody, withQuery, type VendorCallError, type VendorCallOptions } from "@kit/effect";
import type { Effect } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";

import {
	ResendApiKeySchema,
	ResendBatchSchema,
	ResendBroadcastSchema,
	ResendContactSchema,
	ResendContactTopicSchema,
	ResendDeletedSchema,
	ResendDomainSchema,
	ResendEmailAttachmentSchema,
	ResendEmailSchema,
	ResendIdSchema,
	resendListOf,
	ResendReceivedEmailSchema,
	ResendSegmentSchema,
	ResendSuppressionSchema,
	ResendTemplateSchema,
	ResendTopicSchema,
	ResendWebhookAttemptSchema,
	ResendWebhookDeliverySchema,
	ResendWebhookSchema,
	type ResendApiKey,
	type ResendApiKeyInput,
	type ResendBatch,
	type ResendBroadcast,
	type ResendBroadcastInput,
	type ResendBroadcastUpdate,
	type ResendContact,
	type ResendContactInput,
	type ResendContactTopic,
	type ResendContactTopicsUpdate,
	type ResendContactUpdate,
	type ResendDeleted,
	type ResendDomain,
	type ResendDomainInput,
	type ResendDomainUpdate,
	type ResendEmail,
	type ResendEmailAttachment,
	type ResendId,
	type ResendList,
	type ResendPageQuery,
	type ResendReceivedEmail,
	type ResendReceivedQuery,
	type ResendSegment,
	type ResendSendEmailInput,
	type ResendSuppression,
	type ResendTemplate,
	type ResendTemplateInput,
	type ResendTopic,
	type ResendTopicInput,
	type ResendWebhook,
	type ResendWebhookAttempt,
	type ResendWebhookDelivery,
	type ResendWebhookInput,
	type ResendWebhookUpdate,
} from "./resend-schemas";

/** A Resend program: it needs the HTTP client the kit's layer provides, and fails with a vendor error. */
export type ResendProgram<TValue> = Effect.Effect<TValue, VendorCallError, HttpClient.HttpClient>;

/** The vendor name Resend calls are logged and reported under. */
const VENDOR = "resend";
/** The header Resend de-duplicates sends by (for 24 hours). */
const IDEMPOTENCY_KEY_HEADER = "idempotency-key";
const DELETE = HttpClientRequest.make("DELETE");
const { get: GET, post: POST, patch: PATCH } = HttpClientRequest;

/**
 * A path segment for an id or an email address: encoded, so it can never change the path it is sent to.
 *
 * **Design:** SRP — one encoding rule for every operation (DRY).
 */
function segment(id: string): string {
	return encodeURIComponent(id);
}

/**
 * Adds an idempotency key when there is one: a retried send with the same key replays the first result.
 *
 * **Design:** SRP — one optional header.
 */
function idempotent(request: HttpClientRequest.HttpClientRequest, key: string | null): HttpClientRequest.HttpClientRequest {
	return key === null ? request : HttpClientRequest.setHeader(request, IDEMPOTENCY_KEY_HEADER, key);
}

/**
 * Every Resend operation of the sending side, as Effect programs (decision E1): emails (send, batch, read, reschedule,
 * cancel, list, attachments, received mail), domains, API keys, contacts with their segments and topics, segments,
 * topics, broadcasts, templates, suppressions, and webhooks with their event log. Each runs under the kit's call policy.
 *
 * **How to use:** `client.run((api) => api.sendEmail({ from, to, subject, html }, emailLogId))` ({@link ResendClient}),
 * or `yield* api.listDomains()` in Effect code with the kit's layer provided.
 * **Where to use:** anything that talks to Resend; {@link ResendEmailTransport} is built on it.
 * **Design:** SRP — one method per documented operation, each only shaping its request; Inheritance — sending, policy
 * and parsing come from `VendorApi` (DRY); DIP — needs `HttpClient` from context, never the Resend SDK.
 */
export class ResendApi extends VendorApi {
	/**
	 * Keeps the call policy.
	 *
	 * **How to use:** `new ResendApi(options)`.
	 * **Where to use:** {@link ResendClient} builds it; Effect code may build its own.
	 * **Design:** DIP — the policy is injected.
	 */
	public constructor(policy: VendorCallOptions) {
		super(VENDOR, policy);
	}

	// ---- Emails ----------------------------------------------------------------------------------------------------

	/**
	 * Sends one email. `POST /emails`, with `Idempotency-Key` when given (a retry replays, never sends twice).
	 *
	 * **How to use:** `api.sendEmail({ from, to, subject, html, text }, emailLogId)`.
	 * **Where to use:** transactional sends.
	 * **Design:** SRP — shapes one request.
	 */
	public sendEmail(input: ResendSendEmailInput, idempotencyKey: string | null = null): ResendProgram<ResendId> {
		return this.json("sendEmail", idempotent(withJsonBody(POST("/emails"), input), idempotencyKey), ResendIdSchema);
	}

	/**
	 * Sends up to 100 emails in one call. `POST /emails/batch`.
	 *
	 * **How to use:** `api.sendBatch([email1, email2], batchKey)`.
	 * **Where to use:** fan-outs of distinct messages.
	 * **Design:** SRP — shapes one request.
	 */
	public sendBatch(inputs: readonly ResendSendEmailInput[], idempotencyKey: string | null = null): ResendProgram<ResendBatch> {
		return this.json("sendBatch", idempotent(withJsonBody(POST("/emails/batch"), inputs), idempotencyKey), ResendBatchSchema);
	}

	/**
	 * Reads one sent email and its last event. `GET /emails/{id}`.
	 *
	 * **How to use:** `api.getEmail(id)`.
	 * **Where to use:** support views.
	 * **Design:** SRP — shapes one request.
	 */
	public getEmail(id: string): ResendProgram<ResendEmail> {
		return this.json("getEmail", GET(`/emails/${segment(id)}`), ResendEmailSchema);
	}

	/**
	 * Reschedules a scheduled email. `PATCH /emails/{id}`.
	 *
	 * **How to use:** `api.rescheduleEmail(id, "2026-12-24T09:00:00Z")`.
	 * **Where to use:** moving a scheduled send.
	 * **Design:** SRP — shapes one request.
	 */
	public rescheduleEmail(id: string, scheduledAt: string): ResendProgram<ResendId> {
		return this.json("rescheduleEmail", withJsonBody(PATCH(`/emails/${segment(id)}`), { scheduled_at: scheduledAt }), ResendIdSchema);
	}

	/**
	 * Cancels a scheduled email. `POST /emails/{id}/cancel`.
	 *
	 * **How to use:** `api.cancelEmail(id)`.
	 * **Where to use:** withdrawing a scheduled send.
	 * **Design:** SRP — shapes one request.
	 */
	public cancelEmail(id: string): ResendProgram<ResendId> {
		return this.json("cancelEmail", POST(`/emails/${segment(id)}/cancel`), ResendIdSchema);
	}

	/**
	 * Lists sent emails. `GET /emails`.
	 *
	 * **How to use:** `api.listEmails({ limit: 50 })`.
	 * **Where to use:** delivery audits.
	 * **Design:** SRP — shapes one request.
	 */
	public listEmails(query: ResendPageQuery = {}): ResendProgram<ResendList<ResendEmail>> {
		return this.json("listEmails", withQuery(GET("/emails"), query), resendListOf(ResendEmailSchema));
	}

	/**
	 * Lists a sent email's attachments. `GET /emails/{id}/attachments`.
	 *
	 * **How to use:** `api.listEmailAttachments(emailId)`.
	 * **Where to use:** support views.
	 * **Design:** SRP — shapes one request.
	 */
	public listEmailAttachments(emailId: string, query: ResendPageQuery = {}): ResendProgram<ResendList<ResendEmailAttachment>> {
		return this.json("listEmailAttachments", withQuery(GET(`/emails/${segment(emailId)}/attachments`), query), resendListOf(ResendEmailAttachmentSchema));
	}

	/**
	 * Reads one attachment of a sent email, with a download URL. `GET /emails/{id}/attachments/{attachment}`.
	 *
	 * **How to use:** `api.getEmailAttachment(emailId, attachmentId)`.
	 * **Where to use:** support views.
	 * **Design:** SRP — shapes one request.
	 */
	public getEmailAttachment(emailId: string, attachmentId: string): ResendProgram<ResendEmailAttachment> {
		return this.json("getEmailAttachment", GET(`/emails/${segment(emailId)}/attachments/${segment(attachmentId)}`), ResendEmailAttachmentSchema);
	}

	/**
	 * Lists received emails (inbound routing). `GET /emails/receiving`.
	 *
	 * **How to use:** `api.listReceivedEmails({ to: "support@acme.test" })`.
	 * **Where to use:** support inboxes.
	 * **Design:** SRP — shapes one request.
	 */
	public listReceivedEmails(query: ResendReceivedQuery = {}): ResendProgram<ResendList<ResendReceivedEmail>> {
		return this.json("listReceivedEmails", withQuery(GET("/emails/receiving"), query), resendListOf(ResendReceivedEmailSchema));
	}

	/**
	 * Reads one received email. `GET /emails/receiving/{id}`.
	 *
	 * **How to use:** `api.getReceivedEmail(id)`.
	 * **Where to use:** support inboxes.
	 * **Design:** SRP — shapes one request.
	 */
	public getReceivedEmail(id: string): ResendProgram<ResendReceivedEmail> {
		return this.json("getReceivedEmail", GET(`/emails/receiving/${segment(id)}`), ResendReceivedEmailSchema);
	}

	/**
	 * Lists a received email's attachments. `GET /emails/receiving/{id}/attachments`.
	 *
	 * **How to use:** `api.listReceivedEmailAttachments(id)`.
	 * **Where to use:** support inboxes.
	 * **Design:** SRP — shapes one request.
	 */
	public listReceivedEmailAttachments(id: string, query: ResendPageQuery = {}): ResendProgram<ResendList<ResendEmailAttachment>> {
		return this.json("listReceivedEmailAttachments", withQuery(GET(`/emails/receiving/${segment(id)}/attachments`), query), resendListOf(ResendEmailAttachmentSchema));
	}

	/**
	 * Reads one attachment of a received email. `GET /emails/receiving/{id}/attachments/{attachment}`.
	 *
	 * **How to use:** `api.getReceivedEmailAttachment(id, attachmentId)`.
	 * **Where to use:** support inboxes.
	 * **Design:** SRP — shapes one request.
	 */
	public getReceivedEmailAttachment(id: string, attachmentId: string): ResendProgram<ResendEmailAttachment> {
		return this.json("getReceivedEmailAttachment", GET(`/emails/receiving/${segment(id)}/attachments/${segment(attachmentId)}`), ResendEmailAttachmentSchema);
	}

	// ---- Domains -----------------------------------------------------------------------------------------------------

	/**
	 * Adds a sending domain; the answer lists the DNS records to create. `POST /domains`.
	 *
	 * **How to use:** `api.createDomain({ name: "mail.acme.test" })`.
	 * **Where to use:** onboarding a sending domain.
	 * **Design:** SRP — shapes one request.
	 */
	public createDomain(input: ResendDomainInput): ResendProgram<ResendDomain> {
		return this.json("createDomain", withJsonBody(POST("/domains"), input), ResendDomainSchema);
	}

	/**
	 * Lists sending domains. `GET /domains`.
	 *
	 * **How to use:** `api.listDomains()`.
	 * **Where to use:** settings views.
	 * **Design:** SRP — shapes one request.
	 */
	public listDomains(query: ResendPageQuery = {}): ResendProgram<ResendList<ResendDomain>> {
		return this.json("listDomains", withQuery(GET("/domains"), query), resendListOf(ResendDomainSchema));
	}

	/**
	 * Reads one domain and its DNS records. `GET /domains/{id}`.
	 *
	 * **How to use:** `api.getDomain(id)`.
	 * **Where to use:** verification views.
	 * **Design:** SRP — shapes one request.
	 */
	public getDomain(id: string): ResendProgram<ResendDomain> {
		return this.json("getDomain", GET(`/domains/${segment(id)}`), ResendDomainSchema);
	}

	/**
	 * Changes a domain's tracking and TLS. `PATCH /domains/{id}`.
	 *
	 * **How to use:** `api.updateDomain(id, { tls: "enforced" })`.
	 * **Where to use:** settings.
	 * **Design:** SRP — shapes one request.
	 */
	public updateDomain(id: string, input: ResendDomainUpdate): ResendProgram<ResendId> {
		return this.json("updateDomain", withJsonBody(PATCH(`/domains/${segment(id)}`), input), ResendIdSchema);
	}

	/**
	 * Asks Resend to check a domain's DNS records now. `POST /domains/{id}/verify`.
	 *
	 * **How to use:** `api.verifyDomain(id)`.
	 * **Where to use:** after the DNS records were created.
	 * **Design:** SRP — shapes one request.
	 */
	public verifyDomain(id: string): ResendProgram<ResendId> {
		return this.json("verifyDomain", POST(`/domains/${segment(id)}/verify`), ResendIdSchema);
	}

	/**
	 * Removes a domain. `DELETE /domains/{id}`.
	 *
	 * **How to use:** `api.deleteDomain(id)`.
	 * **Where to use:** offboarding.
	 * **Design:** SRP — shapes one request.
	 */
	public deleteDomain(id: string): ResendProgram<ResendDeleted> {
		return this.json("deleteDomain", DELETE(`/domains/${segment(id)}`), ResendDeletedSchema);
	}

	// ---- API keys ----------------------------------------------------------------------------------------------------

	/**
	 * Creates an API key; its token is answered once. `POST /api-keys`.
	 *
	 * **How to use:** `api.createApiKey({ name: "staging", permission: "sending_access" })`.
	 * **Where to use:** provisioning environments.
	 * **Design:** SRP — shapes one request.
	 */
	public createApiKey(input: ResendApiKeyInput): ResendProgram<ResendApiKey> {
		return this.json("createApiKey", withJsonBody(POST("/api-keys"), input), ResendApiKeySchema);
	}

	/**
	 * Lists API keys (no tokens). `GET /api-keys`.
	 *
	 * **How to use:** `api.listApiKeys()`.
	 * **Where to use:** key audits.
	 * **Design:** SRP — shapes one request.
	 */
	public listApiKeys(query: ResendPageQuery = {}): ResendProgram<ResendList<ResendApiKey>> {
		return this.json("listApiKeys", withQuery(GET("/api-keys"), query), resendListOf(ResendApiKeySchema));
	}

	/**
	 * Renames an API key. `PATCH /api-keys/{id}`.
	 *
	 * **How to use:** `api.renameApiKey(id, "production")`.
	 * **Where to use:** key housekeeping.
	 * **Design:** SRP — shapes one request.
	 */
	public renameApiKey(id: string, name: string): ResendProgram<ResendId> {
		return this.json("renameApiKey", withJsonBody(PATCH(`/api-keys/${segment(id)}`), { name }), ResendIdSchema);
	}

	/**
	 * Revokes an API key. `DELETE /api-keys/{id}`.
	 *
	 * **How to use:** `api.deleteApiKey(id)`.
	 * **Where to use:** rotation and incident response.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteApiKey(id: string): ResendProgram<void> {
		return this.acknowledged("deleteApiKey", DELETE(`/api-keys/${segment(id)}`));
	}

	// ---- Contacts ----------------------------------------------------------------------------------------------------

	/**
	 * Creates a contact. `POST /contacts`.
	 *
	 * **How to use:** `api.createContact({ email, first_name })`.
	 * **Where to use:** marketing sign-ups.
	 * **Design:** SRP — shapes one request.
	 */
	public createContact(input: ResendContactInput): ResendProgram<ResendId> {
		return this.json("createContact", withJsonBody(POST("/contacts"), input), ResendIdSchema);
	}

	/**
	 * Lists contacts. `GET /contacts`.
	 *
	 * **How to use:** `api.listContacts({ limit: 100 })`.
	 * **Where to use:** exports, sync jobs.
	 * **Design:** SRP — shapes one request.
	 */
	public listContacts(query: ResendPageQuery = {}): ResendProgram<ResendList<ResendContact>> {
		return this.json("listContacts", withQuery(GET("/contacts"), query), resendListOf(ResendContactSchema));
	}

	/**
	 * Reads one contact by id or email. `GET /contacts/{id|email}`.
	 *
	 * **How to use:** `api.getContact("sam@example.com")`.
	 * **Where to use:** preference centres.
	 * **Design:** SRP — shapes one request.
	 */
	public getContact(idOrEmail: string): ResendProgram<ResendContact> {
		return this.json("getContact", GET(`/contacts/${segment(idOrEmail)}`), ResendContactSchema);
	}

	/**
	 * Changes a contact (an unsubscribe included). `PATCH /contacts/{id|email}`.
	 *
	 * **How to use:** `api.updateContact(email, { unsubscribed: true })`.
	 * **Where to use:** preference centres, one-click unsubscribe.
	 * **Design:** SRP — shapes one request.
	 */
	public updateContact(idOrEmail: string, input: ResendContactUpdate): ResendProgram<ResendId> {
		return this.json("updateContact", withJsonBody(PATCH(`/contacts/${segment(idOrEmail)}`), input), ResendIdSchema);
	}

	/**
	 * Deletes a contact. `DELETE /contacts/{id|email}`.
	 *
	 * **How to use:** `api.deleteContact(email)`.
	 * **Where to use:** erasure requests.
	 * **Design:** SRP — shapes one request.
	 */
	public deleteContact(idOrEmail: string): ResendProgram<ResendDeleted> {
		return this.json("deleteContact", DELETE(`/contacts/${segment(idOrEmail)}`), ResendDeletedSchema);
	}

	/**
	 * Adds a contact to a segment. `POST /contacts/{contact}/segments/{segment}`.
	 *
	 * **How to use:** `api.addContactToSegment(contactId, segmentId)`.
	 * **Where to use:** list management.
	 * **Design:** SRP — shapes one request.
	 */
	public addContactToSegment(contact: string, segmentId: string): ResendProgram<ResendId> {
		return this.json("addContactToSegment", POST(`/contacts/${segment(contact)}/segments/${segment(segmentId)}`), ResendIdSchema);
	}

	/**
	 * Lists the segments a contact belongs to. `GET /contacts/{contact}/segments`.
	 *
	 * **How to use:** `api.listContactSegments(contactId)`.
	 * **Where to use:** preference centres.
	 * **Design:** SRP — shapes one request.
	 */
	public listContactSegments(contact: string, query: ResendPageQuery = {}): ResendProgram<ResendList<ResendSegment>> {
		return this.json("listContactSegments", withQuery(GET(`/contacts/${segment(contact)}/segments`), query), resendListOf(ResendSegmentSchema));
	}

	/**
	 * Removes a contact from a segment. `DELETE /contacts/{contact}/segments/{segment}`.
	 *
	 * **How to use:** `api.removeContactFromSegment(contactId, segmentId)`.
	 * **Where to use:** list management.
	 * **Design:** SRP — shapes one request.
	 */
	public removeContactFromSegment(contact: string, segmentId: string): ResendProgram<ResendDeleted> {
		return this.json("removeContactFromSegment", DELETE(`/contacts/${segment(contact)}/segments/${segment(segmentId)}`), ResendDeletedSchema);
	}

	/**
	 * A contact's topic choices. `GET /contacts/{contact}/topics`.
	 *
	 * **How to use:** `api.getContactTopics(contactId)`.
	 * **Where to use:** preference centres.
	 * **Design:** SRP — shapes one request.
	 */
	public getContactTopics(contact: string, query: ResendPageQuery = {}): ResendProgram<ResendList<ResendContactTopic>> {
		return this.json("getContactTopics", withQuery(GET(`/contacts/${segment(contact)}/topics`), query), resendListOf(ResendContactTopicSchema));
	}

	/**
	 * Changes a contact's topic choices. `PATCH /contacts/{contact}/topics`.
	 *
	 * **How to use:** `api.updateContactTopics(contactId, [{ id: topicId, subscription: "opt_out" }])`.
	 * **Where to use:** preference centres.
	 * **Design:** SRP — shapes one request.
	 */
	public updateContactTopics(contact: string, choices: ResendContactTopicsUpdate): ResendProgram<ResendId> {
		return this.json("updateContactTopics", withJsonBody(PATCH(`/contacts/${segment(contact)}/topics`), choices), ResendIdSchema);
	}

	// ---- Segments ----------------------------------------------------------------------------------------------------

	/**
	 * Creates a segment. `POST /segments`.
	 *
	 * **How to use:** `api.createSegment("Active users")`.
	 * **Where to use:** audience set-up.
	 * **Design:** SRP — shapes one request.
	 */
	public createSegment(name: string): ResendProgram<ResendId> {
		return this.json("createSegment", withJsonBody(POST("/segments"), { name }), ResendIdSchema);
	}

	/**
	 * Lists segments. `GET /segments`.
	 *
	 * **How to use:** `api.listSegments()`.
	 * **Where to use:** audience views.
	 * **Design:** SRP — shapes one request.
	 */
	public listSegments(query: ResendPageQuery = {}): ResendProgram<ResendList<ResendSegment>> {
		return this.json("listSegments", withQuery(GET("/segments"), query), resendListOf(ResendSegmentSchema));
	}

	/**
	 * Reads one segment. `GET /segments/{id}`.
	 *
	 * **How to use:** `api.getSegment(id)`.
	 * **Where to use:** audience views.
	 * **Design:** SRP — shapes one request.
	 */
	public getSegment(id: string): ResendProgram<ResendSegment> {
		return this.json("getSegment", GET(`/segments/${segment(id)}`), ResendSegmentSchema);
	}

	/**
	 * Renames a segment. `PATCH /segments/{id}`.
	 *
	 * **How to use:** `api.renameSegment(id, "Churned")`.
	 * **Where to use:** audience housekeeping.
	 * **Design:** SRP — shapes one request.
	 */
	public renameSegment(id: string, name: string): ResendProgram<ResendId> {
		return this.json("renameSegment", withJsonBody(PATCH(`/segments/${segment(id)}`), { name }), ResendIdSchema);
	}

	/**
	 * Deletes a segment. `DELETE /segments/{id}`.
	 *
	 * **How to use:** `api.deleteSegment(id)`.
	 * **Where to use:** audience housekeeping.
	 * **Design:** SRP — shapes one request.
	 */
	public deleteSegment(id: string): ResendProgram<ResendDeleted> {
		return this.json("deleteSegment", DELETE(`/segments/${segment(id)}`), ResendDeletedSchema);
	}

	/**
	 * Lists a segment's contacts. `GET /segments/{id}/contacts`.
	 *
	 * **How to use:** `api.listSegmentContacts(id, { limit: 100 })`.
	 * **Where to use:** exports.
	 * **Design:** SRP — shapes one request.
	 */
	public listSegmentContacts(id: string, query: ResendPageQuery = {}): ResendProgram<ResendList<ResendContact>> {
		return this.json("listSegmentContacts", withQuery(GET(`/segments/${segment(id)}/contacts`), query), resendListOf(ResendContactSchema));
	}

	// ---- Topics ------------------------------------------------------------------------------------------------------

	/**
	 * Creates a topic. `POST /topics`.
	 *
	 * **How to use:** `api.createTopic({ name: "Product news", default_subscription: "opt_in" })`.
	 * **Where to use:** subscription set-up.
	 * **Design:** SRP — shapes one request.
	 */
	public createTopic(input: ResendTopicInput): ResendProgram<ResendId> {
		return this.json("createTopic", withJsonBody(POST("/topics"), input), ResendIdSchema);
	}

	/**
	 * Lists topics. `GET /topics`.
	 *
	 * **How to use:** `api.listTopics()`.
	 * **Where to use:** preference centres.
	 * **Design:** SRP — shapes one request.
	 */
	public listTopics(query: ResendPageQuery = {}): ResendProgram<ResendList<ResendTopic>> {
		return this.json("listTopics", withQuery(GET("/topics"), query), resendListOf(ResendTopicSchema));
	}

	/**
	 * Reads one topic. `GET /topics/{id}`.
	 *
	 * **How to use:** `api.getTopic(id)`.
	 * **Where to use:** preference centres.
	 * **Design:** SRP — shapes one request.
	 */
	public getTopic(id: string): ResendProgram<ResendTopic> {
		return this.json("getTopic", GET(`/topics/${segment(id)}`), ResendTopicSchema);
	}

	/**
	 * Changes a topic. `PATCH /topics/{id}`.
	 *
	 * **How to use:** `api.updateTopic(id, { name: "News" })`.
	 * **Where to use:** subscription housekeeping.
	 * **Design:** SRP — shapes one request.
	 */
	public updateTopic(id: string, input: ResendTopicInput): ResendProgram<ResendId> {
		return this.json("updateTopic", withJsonBody(PATCH(`/topics/${segment(id)}`), input), ResendIdSchema);
	}

	/**
	 * Deletes a topic. `DELETE /topics/{id}`.
	 *
	 * **How to use:** `api.deleteTopic(id)`.
	 * **Where to use:** subscription housekeeping.
	 * **Design:** SRP — shapes one request.
	 */
	public deleteTopic(id: string): ResendProgram<ResendDeleted> {
		return this.json("deleteTopic", DELETE(`/topics/${segment(id)}`), ResendDeletedSchema);
	}

	// ---- Broadcasts --------------------------------------------------------------------------------------------------

	/**
	 * Creates a draft broadcast to a segment. `POST /broadcasts`.
	 *
	 * **How to use:** `api.createBroadcast({ segment_id, from, subject, html })`.
	 * **Where to use:** newsletters and announcements.
	 * **Design:** SRP — shapes one request.
	 */
	public createBroadcast(input: ResendBroadcastInput): ResendProgram<ResendId> {
		return this.json("createBroadcast", withJsonBody(POST("/broadcasts"), input), ResendIdSchema);
	}

	/**
	 * Lists broadcasts. `GET /broadcasts`.
	 *
	 * **How to use:** `api.listBroadcasts()`.
	 * **Where to use:** campaign views.
	 * **Design:** SRP — shapes one request.
	 */
	public listBroadcasts(query: ResendPageQuery = {}): ResendProgram<ResendList<ResendBroadcast>> {
		return this.json("listBroadcasts", withQuery(GET("/broadcasts"), query), resendListOf(ResendBroadcastSchema));
	}

	/**
	 * Reads one broadcast. `GET /broadcasts/{id}`.
	 *
	 * **How to use:** `api.getBroadcast(id)`.
	 * **Where to use:** campaign views.
	 * **Design:** SRP — shapes one request.
	 */
	public getBroadcast(id: string): ResendProgram<ResendBroadcast> {
		return this.json("getBroadcast", GET(`/broadcasts/${segment(id)}`), ResendBroadcastSchema);
	}

	/**
	 * Changes a draft broadcast. `PATCH /broadcasts/{id}`.
	 *
	 * **How to use:** `api.updateBroadcast(id, { subject })`.
	 * **Where to use:** editing a draft.
	 * **Design:** SRP — shapes one request.
	 */
	public updateBroadcast(id: string, input: ResendBroadcastUpdate): ResendProgram<ResendId> {
		return this.json("updateBroadcast", withJsonBody(PATCH(`/broadcasts/${segment(id)}`), input), ResendIdSchema);
	}

	/**
	 * Sends a broadcast now, or schedules it. `POST /broadcasts/{id}/send`.
	 *
	 * **How to use:** `api.sendBroadcast(id)` or `api.sendBroadcast(id, "in 1 hour")`.
	 * **Where to use:** launching a campaign.
	 * **Design:** SRP — shapes one request; no body when sending now.
	 */
	public sendBroadcast(id: string, scheduledAt: string | null = null): ResendProgram<ResendId> {
		const request = POST(`/broadcasts/${segment(id)}/send`);
		return this.json("sendBroadcast", scheduledAt === null ? request : withJsonBody(request, { scheduled_at: scheduledAt }), ResendIdSchema);
	}

	/**
	 * Cancels a scheduled broadcast. `POST /broadcasts/{id}/cancel`.
	 *
	 * **How to use:** `api.cancelBroadcast(id)`.
	 * **Where to use:** withdrawing a scheduled campaign.
	 * **Design:** SRP — shapes one request.
	 */
	public cancelBroadcast(id: string): ResendProgram<ResendId> {
		return this.json("cancelBroadcast", POST(`/broadcasts/${segment(id)}/cancel`), ResendIdSchema);
	}

	/**
	 * Deletes a draft broadcast. `DELETE /broadcasts/{id}`.
	 *
	 * **How to use:** `api.deleteBroadcast(id)`.
	 * **Where to use:** draft housekeeping.
	 * **Design:** SRP — shapes one request.
	 */
	public deleteBroadcast(id: string): ResendProgram<ResendDeleted> {
		return this.json("deleteBroadcast", DELETE(`/broadcasts/${segment(id)}`), ResendDeletedSchema);
	}

	/**
	 * Copies a broadcast into a new draft. `POST /broadcasts/{id}/duplicate`.
	 *
	 * **How to use:** `api.duplicateBroadcast(id)`.
	 * **Where to use:** recurring campaigns.
	 * **Design:** SRP — shapes one request.
	 */
	public duplicateBroadcast(id: string): ResendProgram<ResendId> {
		return this.json("duplicateBroadcast", POST(`/broadcasts/${segment(id)}/duplicate`), ResendIdSchema);
	}

	// ---- Templates ---------------------------------------------------------------------------------------------------

	/**
	 * Creates a template at Resend. `POST /templates`.
	 *
	 * **How to use:** `api.createTemplate({ name, html, variables: [{ key: "name", type: "string" }] })`.
	 * **Where to use:** templates edited outside the product's code.
	 * **Design:** SRP — shapes one request.
	 */
	public createTemplate(input: ResendTemplateInput): ResendProgram<ResendId> {
		return this.json("createTemplate", withJsonBody(POST("/templates"), input), ResendIdSchema);
	}

	/**
	 * Lists templates. `GET /templates`.
	 *
	 * **How to use:** `api.listTemplates({ limit: 20 })`.
	 * **Where to use:** template pickers.
	 * **Design:** SRP — shapes one request.
	 */
	public listTemplates(query: ResendPageQuery = {}): ResendProgram<ResendList<ResendTemplate>> {
		return this.json("listTemplates", withQuery(GET("/templates"), query), resendListOf(ResendTemplateSchema));
	}

	/**
	 * Reads one template by id or alias. `GET /templates/{id}`.
	 *
	 * **How to use:** `api.getTemplate(id)`.
	 * **Where to use:** template views.
	 * **Design:** SRP — shapes one request.
	 */
	public getTemplate(id: string): ResendProgram<ResendTemplate> {
		return this.json("getTemplate", GET(`/templates/${segment(id)}`), ResendTemplateSchema);
	}

	/**
	 * Changes a template. `PATCH /templates/{id}`.
	 *
	 * **How to use:** `api.updateTemplate(id, { name, html })`.
	 * **Where to use:** template edits.
	 * **Design:** SRP — shapes one request.
	 */
	public updateTemplate(id: string, input: ResendTemplateInput): ResendProgram<ResendId> {
		return this.json("updateTemplate", withJsonBody(PATCH(`/templates/${segment(id)}`), input), ResendIdSchema);
	}

	/**
	 * Deletes a template. `DELETE /templates/{id}`.
	 *
	 * **How to use:** `api.deleteTemplate(id)`.
	 * **Where to use:** template housekeeping.
	 * **Design:** SRP — shapes one request.
	 */
	public deleteTemplate(id: string): ResendProgram<ResendDeleted> {
		return this.json("deleteTemplate", DELETE(`/templates/${segment(id)}`), ResendDeletedSchema);
	}

	/**
	 * Publishes a template's draft. `POST /templates/{id}/publish`.
	 *
	 * **How to use:** `api.publishTemplate(id)`.
	 * **Where to use:** releasing a template change.
	 * **Design:** SRP — shapes one request.
	 */
	public publishTemplate(id: string): ResendProgram<ResendId> {
		return this.json("publishTemplate", POST(`/templates/${segment(id)}/publish`), ResendIdSchema);
	}

	/**
	 * Copies a template. `POST /templates/{id}/duplicate`.
	 *
	 * **How to use:** `api.duplicateTemplate(id)`.
	 * **Where to use:** variants.
	 * **Design:** SRP — shapes one request.
	 */
	public duplicateTemplate(id: string): ResendProgram<ResendId> {
		return this.json("duplicateTemplate", POST(`/templates/${segment(id)}/duplicate`), ResendIdSchema);
	}

	// ---- Suppressions ------------------------------------------------------------------------------------------------

	/**
	 * Stops all sending to an address. `POST /suppressions`.
	 *
	 * **How to use:** `api.addSuppression("bounced@example.com")`.
	 * **Where to use:** hard bounces and complaints a product learns of elsewhere.
	 * **Design:** SRP — shapes one request.
	 */
	public addSuppression(email: string): ResendProgram<ResendId> {
		return this.json("addSuppression", withJsonBody(POST("/suppressions"), { email }), ResendIdSchema);
	}

	/**
	 * Suppresses many addresses at once. `POST /suppressions/batch/add`.
	 *
	 * **How to use:** `api.addSuppressions(["a@example.com", "b@example.com"])`.
	 * **Where to use:** imports from another provider.
	 * **Design:** SRP — shapes one request.
	 */
	public addSuppressions(emails: readonly string[]): ResendProgram<ResendList<ResendId>> {
		return this.json("addSuppressions", withJsonBody(POST("/suppressions/batch/add"), { emails }), resendListOf(ResendIdSchema));
	}

	/**
	 * Lists suppressed addresses. `GET /suppressions`.
	 *
	 * **How to use:** `api.listSuppressions()`.
	 * **Where to use:** deliverability audits.
	 * **Design:** SRP — shapes one request.
	 */
	public listSuppressions(query: ResendPageQuery = {}): ResendProgram<ResendList<ResendSuppression>> {
		return this.json("listSuppressions", withQuery(GET("/suppressions"), query), resendListOf(ResendSuppressionSchema));
	}

	/**
	 * Reads one suppression. `GET /suppressions/{id}`.
	 *
	 * **How to use:** `api.getSuppression(id)`.
	 * **Where to use:** deliverability audits.
	 * **Design:** SRP — shapes one request.
	 */
	public getSuppression(id: string): ResendProgram<ResendSuppression> {
		return this.json("getSuppression", GET(`/suppressions/${segment(id)}`), ResendSuppressionSchema);
	}

	/**
	 * Lifts one suppression. `DELETE /suppressions/{id}`.
	 *
	 * **How to use:** `api.removeSuppression(id)`.
	 * **Where to use:** an address fixed by its owner.
	 * **Design:** SRP — shapes one request.
	 */
	public removeSuppression(id: string): ResendProgram<ResendDeleted> {
		return this.json("removeSuppression", DELETE(`/suppressions/${segment(id)}`), ResendDeletedSchema);
	}

	/**
	 * Lifts many suppressions at once. `POST /suppressions/batch/remove`.
	 *
	 * **How to use:** `api.removeSuppressions([id1, id2])`.
	 * **Where to use:** clean-ups.
	 * **Design:** SRP — shapes one request.
	 */
	public removeSuppressions(ids: readonly string[]): ResendProgram<ResendList<ResendId>> {
		return this.json("removeSuppressions", withJsonBody(POST("/suppressions/batch/remove"), { ids }), resendListOf(ResendIdSchema));
	}

	// ---- Webhooks ----------------------------------------------------------------------------------------------------

	/**
	 * Registers a webhook endpoint; keep the answer's `signing_secret`. `POST /webhooks`.
	 *
	 * **How to use:** `api.createWebhook({ endpoint, events: ["email.delivered", "email.bounced"] })`.
	 * **Where to use:** deployment set-up.
	 * **Design:** SRP — shapes one request.
	 */
	public createWebhook(input: ResendWebhookInput): ResendProgram<ResendWebhook> {
		return this.json("createWebhook", withJsonBody(POST("/webhooks"), input), ResendWebhookSchema);
	}

	/**
	 * Lists webhook endpoints. `GET /webhooks`.
	 *
	 * **How to use:** `api.listWebhooks()`.
	 * **Where to use:** checking a deployment's registration.
	 * **Design:** SRP — shapes one request.
	 */
	public listWebhooks(query: ResendPageQuery = {}): ResendProgram<ResendList<ResendWebhook>> {
		return this.json("listWebhooks", withQuery(GET("/webhooks"), query), resendListOf(ResendWebhookSchema));
	}

	/**
	 * Reads one webhook endpoint. `GET /webhooks/{id}`.
	 *
	 * **How to use:** `api.getWebhook(id)`.
	 * **Where to use:** checking a registration.
	 * **Design:** SRP — shapes one request.
	 */
	public getWebhook(id: string): ResendProgram<ResendWebhook> {
		return this.json("getWebhook", GET(`/webhooks/${segment(id)}`), ResendWebhookSchema);
	}

	/**
	 * Changes a webhook endpoint, or turns it off. `PATCH /webhooks/{id}`.
	 *
	 * **How to use:** `api.updateWebhook(id, { status: "disabled" })`.
	 * **Where to use:** moving or pausing a deployment.
	 * **Design:** SRP — shapes one request.
	 */
	public updateWebhook(id: string, input: ResendWebhookUpdate): ResendProgram<ResendId> {
		return this.json("updateWebhook", withJsonBody(PATCH(`/webhooks/${segment(id)}`), input), ResendIdSchema);
	}

	/**
	 * Removes a webhook endpoint. `DELETE /webhooks/{id}`.
	 *
	 * **How to use:** `api.deleteWebhook(id)`.
	 * **Where to use:** tearing a deployment down.
	 * **Design:** SRP — shapes one request.
	 */
	public deleteWebhook(id: string): ResendProgram<ResendDeleted> {
		return this.json("deleteWebhook", DELETE(`/webhooks/${segment(id)}`), ResendDeletedSchema);
	}

	/**
	 * Issues a new signing secret for an endpoint. `POST /webhooks/{id}/signing-secret/rotate`.
	 *
	 * **How to use:** `api.rotateWebhookSecret(id)`; configure the answer's `signing_secret`.
	 * **Where to use:** secret rotation.
	 * **Design:** SRP — shapes one request.
	 */
	public rotateWebhookSecret(id: string): ResendProgram<ResendWebhook> {
		return this.json("rotateWebhookSecret", POST(`/webhooks/${segment(id)}/signing-secret/rotate`), ResendWebhookSchema);
	}

	/**
	 * Lists the events an endpoint was sent. `GET /webhooks/{id}/events`.
	 *
	 * **How to use:** `api.listWebhookEvents(id)`.
	 * **Where to use:** debugging missed deliveries.
	 * **Design:** SRP — shapes one request.
	 */
	public listWebhookEvents(webhookId: string, query: ResendPageQuery = {}): ResendProgram<ResendList<ResendWebhookDelivery>> {
		return this.json("listWebhookEvents", withQuery(GET(`/webhooks/${segment(webhookId)}/events`), query), resendListOf(ResendWebhookDeliverySchema));
	}

	/**
	 * Reads one event an endpoint was sent. `GET /webhooks/{id}/events/{event}`.
	 *
	 * **How to use:** `api.getWebhookEvent(webhookId, eventId)`.
	 * **Where to use:** debugging a delivery.
	 * **Design:** SRP — shapes one request.
	 */
	public getWebhookEvent(webhookId: string, eventId: string): ResendProgram<ResendWebhookDelivery> {
		return this.json("getWebhookEvent", GET(`/webhooks/${segment(webhookId)}/events/${segment(eventId)}`), ResendWebhookDeliverySchema);
	}

	/**
	 * Lists the delivery attempts of one event. `GET /webhooks/{id}/events/{event}/attempts`.
	 *
	 * **How to use:** `api.listWebhookEventAttempts(webhookId, eventId)`.
	 * **Where to use:** debugging a failing endpoint.
	 * **Design:** SRP — shapes one request.
	 */
	public listWebhookEventAttempts(webhookId: string, eventId: string): ResendProgram<ResendList<ResendWebhookAttempt>> {
		return this.json("listWebhookEventAttempts", GET(`/webhooks/${segment(webhookId)}/events/${segment(eventId)}/attempts`), resendListOf(ResendWebhookAttemptSchema));
	}

	/**
	 * Sends one event to the endpoint again. `POST /webhooks/{id}/events/{event}/replay`.
	 *
	 * **How to use:** `api.replayWebhookEvent(webhookId, eventId)`.
	 * **Where to use:** recovering a missed delivery.
	 * **Design:** SRP — shapes one request.
	 */
	public replayWebhookEvent(webhookId: string, eventId: string): ResendProgram<ResendId> {
		return this.json("replayWebhookEvent", POST(`/webhooks/${segment(webhookId)}/events/${segment(eventId)}/replay`), ResendIdSchema);
	}
}
