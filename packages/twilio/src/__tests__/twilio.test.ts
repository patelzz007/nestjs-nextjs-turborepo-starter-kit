import { createHmac } from "node:crypto";

import { VendorRateLimitedError, VendorRejectedError, VendorResponseInvalidError, VendorServerError, VendorTimeoutError } from "@kit/effect";
import { jsonAnswer, scriptedHttpClient } from "@kit/effect/testing";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
	isTwilioOptOut,
	TWILIO_API_BASE_URL,
	TWILIO_LOOKUPS_BASE_URL,
	TWILIO_MESSAGING_BASE_URL,
	TwilioClient,
	twilioEndpoint,
	TwilioInboundMessageSchema,
	TwilioOptionsSchema,
	twilioSendOutcomeOf,
	TwilioSmsSender,
	TwilioStatusCallbackSchema,
	twilioWebhookVerifier,
	type TwilioApi,
	type TwilioProgram,
} from "../index";

const OPTIONS = { accountSid: "AC1", authToken: "token", retry: { attempts: 0, baseDelayMs: 1 } };
const ACCOUNT = `${TWILIO_API_BASE_URL}/Accounts/AC1`;
const MESSAGE = { sid: "SM1", status: "queued", to: "+60123456789", body: "Hi", error_code: null };
const MEDIA = { sid: "ME1", content_type: "image/png", parent_sid: "SM1" };
const SERVICE = { sid: "MG1", friendly_name: "Acme", sticky_sender: true };
const NUMBER = { sid: "PN1", phone_number: "+15005550006", capabilities: ["SMS"], service_sid: "MG1" };
const LOOKUP = { phone_number: "+60123456789", valid: true, country_code: "MY", line_type_intelligence: { type: "mobile", carrier_name: "Acme" } };
const NEXT_URI = "/2010-04-01/Accounts/AC1/Messages.json?PageSize=1&Page=1&PageToken=PAabc";
const CONTEXT = { vendor: "twilio", operation: "createMessage" };

/** An acknowledged operation's program, answering `undefined` so it fits the table's one call type. */
const acknowledged = (program: TwilioProgram<void>): TwilioProgram<undefined> => Effect.as(program, undefined);

/** One operation: what it is called with, what Twilio answers, the request it must send and what it reads. */
interface OperationCase {
	readonly name: string;
	readonly call: (api: TwilioApi) => TwilioProgram<object | undefined>;
	readonly method: string;
	readonly url: string;
	readonly answer: object;
	readonly result: object | undefined;
	readonly form?: string;
	readonly status?: number;
}

const CASES: readonly OperationCase[] = [
	{
		name: "createMessage",
		call: (api) => api.createMessage({ To: "+60123456789", MessagingServiceSid: "MG1", Body: "Hi", MediaUrl: ["https://a/1.png", "https://a/2.png"], SmartEncoded: true }),
		method: "POST",
		url: `${ACCOUNT}/Messages.json`,
		answer: MESSAGE,
		result: MESSAGE,
		form: "To=%2B60123456789&MessagingServiceSid=MG1&Body=Hi&MediaUrl=https%3A%2F%2Fa%2F1.png&MediaUrl=https%3A%2F%2Fa%2F2.png&SmartEncoded=true",
	},
	{ name: "getMessage", call: (api) => api.getMessage("SM/1"), method: "GET", url: `${ACCOUNT}/Messages/SM%2F1.json`, answer: MESSAGE, result: MESSAGE },
	{
		name: "listMessages",
		call: (api) => api.listMessages({ To: "+60123456789", PageSize: 1 }),
		method: "GET",
		url: `${ACCOUNT}/Messages.json?To=%2B60123456789&PageSize=1`,
		answer: { messages: [MESSAGE], next_page_uri: NEXT_URI },
		result: { items: [MESSAGE], nextPageToken: "PAabc", nextPage: 1 },
	},
	{
		name: "updateMessage",
		call: (api) => api.updateMessage("SM1", { Body: "" }),
		method: "POST",
		url: `${ACCOUNT}/Messages/SM1.json`,
		answer: MESSAGE,
		result: MESSAGE,
		form: "Body=",
	},
	{
		name: "deleteMessage",
		call: (api) => acknowledged(api.deleteMessage("SM1")),
		method: "DELETE",
		url: `${ACCOUNT}/Messages/SM1.json`,
		answer: {},
		status: 204,
		result: undefined,
	},
	{
		name: "listMessageMedia",
		call: (api) => api.listMessageMedia("SM1"),
		method: "GET",
		url: `${ACCOUNT}/Messages/SM1/Media.json`,
		answer: { media_list: [MEDIA], next_page_uri: null },
		result: { items: [MEDIA], nextPageToken: null, nextPage: null },
	},
	{ name: "getMessageMedia", call: (api) => api.getMessageMedia("SM1", "ME1"), method: "GET", url: `${ACCOUNT}/Messages/SM1/Media/ME1.json`, answer: MEDIA, result: MEDIA },
	{
		name: "deleteMessageMedia",
		call: (api) => acknowledged(api.deleteMessageMedia("SM1", "ME1")),
		method: "DELETE",
		url: `${ACCOUNT}/Messages/SM1/Media/ME1.json`,
		answer: {},
		status: 204,
		result: undefined,
	},
	{
		name: "createMessagingService",
		call: (api) => api.createMessagingService({ FriendlyName: "Acme", StickySender: true }),
		method: "POST",
		url: `${TWILIO_MESSAGING_BASE_URL}/Services`,
		answer: SERVICE,
		result: SERVICE,
		form: "FriendlyName=Acme&StickySender=true",
	},
	{
		name: "getMessagingService",
		call: (api) => api.getMessagingService("MG1"),
		method: "GET",
		url: `${TWILIO_MESSAGING_BASE_URL}/Services/MG1`,
		answer: SERVICE,
		result: SERVICE,
	},
	{
		name: "listMessagingServices",
		call: (api) => api.listMessagingServices({ PageSize: 20 }),
		method: "GET",
		url: `${TWILIO_MESSAGING_BASE_URL}/Services?PageSize=20`,
		answer: { meta: { next_page_url: `${TWILIO_MESSAGING_BASE_URL}/Services?PageSize=20&Page=1&PageToken=PAx` }, services: [SERVICE] },
		result: { items: [SERVICE], nextPageToken: "PAx", nextPage: 1 },
	},
	{
		name: "updateMessagingService",
		call: (api) => api.updateMessagingService("MG1", { StatusCallback: "https://api.acme.test/status" }),
		method: "POST",
		url: `${TWILIO_MESSAGING_BASE_URL}/Services/MG1`,
		answer: SERVICE,
		result: SERVICE,
		form: "StatusCallback=https%3A%2F%2Fapi.acme.test%2Fstatus",
	},
	{
		name: "deleteMessagingService",
		call: (api) => acknowledged(api.deleteMessagingService("MG1")),
		method: "DELETE",
		url: `${TWILIO_MESSAGING_BASE_URL}/Services/MG1`,
		answer: {},
		status: 204,
		result: undefined,
	},
	{
		name: "addServicePhoneNumber",
		call: (api) => api.addServicePhoneNumber("MG1", "PN1"),
		method: "POST",
		url: `${TWILIO_MESSAGING_BASE_URL}/Services/MG1/PhoneNumbers`,
		answer: NUMBER,
		result: NUMBER,
		form: "PhoneNumberSid=PN1",
	},
	{
		name: "getServicePhoneNumber",
		call: (api) => api.getServicePhoneNumber("MG1", "PN1"),
		method: "GET",
		url: `${TWILIO_MESSAGING_BASE_URL}/Services/MG1/PhoneNumbers/PN1`,
		answer: NUMBER,
		result: NUMBER,
	},
	{
		name: "listServicePhoneNumbers",
		call: (api) => api.listServicePhoneNumbers("MG1"),
		method: "GET",
		url: `${TWILIO_MESSAGING_BASE_URL}/Services/MG1/PhoneNumbers`,
		answer: { meta: { next_page_url: null }, phone_numbers: [NUMBER] },
		result: { items: [NUMBER], nextPageToken: null, nextPage: null },
	},
	{
		name: "removeServicePhoneNumber",
		call: (api) => acknowledged(api.removeServicePhoneNumber("MG1", "PN1")),
		method: "DELETE",
		url: `${TWILIO_MESSAGING_BASE_URL}/Services/MG1/PhoneNumbers/PN1`,
		answer: {},
		status: 204,
		result: undefined,
	},
	{
		name: "lookupPhoneNumber",
		call: (api) => api.lookupPhoneNumber("+60123456789", ["line_type_intelligence", "sms_pumping_risk"]),
		method: "GET",
		url: `${TWILIO_LOOKUPS_BASE_URL}/PhoneNumbers/%2B60123456789?Fields=line_type_intelligence%2Csms_pumping_risk`,
		answer: LOOKUP,
		result: LOOKUP,
	},
];

describe("TwilioApi", () => {
	it.each(CASES)("$name sends $method $url and reads the answer", async ({ call, method, url, answer, result, form, status }) => {
		const script = scriptedHttpClient([jsonAnswer(answer, status)]);
		const client = new TwilioClient(OPTIONS, script.layer);
		await expect(client.run(call)).resolves.toStrictEqual(result);
		const [sent] = script.requests;
		expect({ method: sent?.method, url: sent?.url, form: sent?.body ?? undefined }).toStrictEqual({ method, url, form });
		expect(sent?.headers.authorization).toBe(`Basic ${Buffer.from("AC1:token").toString("base64")}`);
		await client.dispose();
	});

	it("covers every operation the API class offers", () => {
		const offered = Object.getOwnPropertyNames(Object.getPrototypeOf(new TwilioClient(OPTIONS).api)).filter((name) => name !== "constructor");
		expect(CASES.map((operation) => operation.name).sort()).toStrictEqual(offered.sort());
	});

	it("reads a list without a next link, and a next link without a page number", async () => {
		const script = scriptedHttpClient([
			jsonAnswer({ messages: [] }),
			jsonAnswer({ meta: { next_page_url: `${TWILIO_MESSAGING_BASE_URL}/Services?PageToken=PAy` }, services: [] }),
		]);
		const client = new TwilioClient(OPTIONS, script.layer);
		await expect(client.run((api) => api.listMessages())).resolves.toStrictEqual({ items: [], nextPageToken: null, nextPage: null });
		await expect(client.run((api) => api.listMessagingServices())).resolves.toStrictEqual({ items: [], nextPageToken: "PAy", nextPage: null });
	});

	it("looks a number up without data packages when none are asked for", async () => {
		const script = scriptedHttpClient([jsonAnswer(LOOKUP)]);
		await new TwilioClient(OPTIONS, script.layer).run((api) => api.lookupPhoneNumber("+60123456789"));
		const [sent] = script.requests;
		expect(sent?.url).toBe(`${TWILIO_LOOKUPS_BASE_URL}/PhoneNumbers/%2B60123456789`);
	});
});

describe("Twilio options", () => {
	it("authenticate with an API key when one is given, and refuse a blank token", () => {
		const options = TwilioOptionsSchema.parse({ accountSid: "AC1", authToken: "secret", apiKeySid: "SK1" });
		expect(twilioEndpoint(options)).toStrictEqual({
			baseUrl: "",
			headers: { authorization: `Basic ${Buffer.from("SK1:secret").toString("base64")}`, accept: "application/json" },
		});
		expect(TwilioOptionsSchema.safeParse({ accountSid: "AC1", authToken: "" }).success).toBe(false);
	});
});

describe("TwilioSmsSender", () => {
	const SETTINGS = { messagingServiceSid: "MG1", statusCallbackUrl: "https://api.acme.test/v1/webhooks/twilio/status" };
	const SMS = { deliveryId: "d-1", to: "+60123456789", text: "Your code is 123456" };

	it("sends through the Messaging Service with the status callback, and answers the message SID", async () => {
		const script = scriptedHttpClient([jsonAnswer(MESSAGE, 201)]);
		const sender = new TwilioSmsSender(new TwilioClient(OPTIONS, script.layer), SETTINGS);
		await expect(sender.send(SMS)).resolves.toStrictEqual({ kind: "sent", providerMessageId: "SM1" });
		const [sent] = script.requests;
		expect(sent?.body).toBe("To=%2B60123456789&MessagingServiceSid=MG1&Body=Your+code+is+123456&StatusCallback=https%3A%2F%2Fapi.acme.test%2Fv1%2Fwebhooks%2Ftwilio%2Fstatus");
		expect({ provider: sender.provider, live: sender.live }).toStrictEqual({ provider: "twilio", live: true });
	});

	it("answers an unusable number as an invalid destination", async () => {
		const script = scriptedHttpClient([jsonAnswer({ code: 21614, message: "'To' number is not a valid mobile number", status: 400 }, 400)]);
		await expect(new TwilioSmsSender(new TwilioClient(OPTIONS, script.layer), SETTINGS).send(SMS)).resolves.toStrictEqual({
			kind: "invalid-destination",
			error: "21614: 'To' number is not a valid mobile number",
		});
	});

	it.each([
		{
			label: "another refusal",
			error: new VendorRejectedError({ ...CONTEXT, status: 401, reason: '{"code":20003,"message":"Authenticate"}' }),
			outcome: { kind: "failed", retryable: false, error: "20003: Authenticate" },
		},
		{
			label: "a refusal without a message",
			error: new VendorRejectedError({ ...CONTEXT, status: 400, reason: '{"code":21602}' }),
			outcome: { kind: "failed", retryable: false, error: "21602: " },
		},
		{
			label: "an unreadable refusal",
			error: new VendorRejectedError({ ...CONTEXT, status: 400, reason: "<html>" }),
			outcome: { kind: "failed", retryable: false, error: "HTTP 400" },
		},
		{ label: "a rate limit", error: new VendorRateLimitedError({ ...CONTEXT, retryAfterMs: null }), outcome: { kind: "failed", retryable: true, error: "HTTP 429" } },
		{ label: "a server error", error: new VendorServerError({ ...CONTEXT, status: 503 }), outcome: { kind: "failed", retryable: true, error: "HTTP 503" } },
		{
			label: "an unreadable answer (it may have been sent)",
			error: new VendorResponseInvalidError({ ...CONTEXT, reason: "sid: Required" }),
			outcome: { kind: "failed", retryable: false, error: "Twilio's answer could not be read (sid: Required)" },
		},
		{ label: "a timeout", error: new VendorTimeoutError({ ...CONTEXT, timeoutMs: 1 }), outcome: { kind: "failed", retryable: true, error: "VendorTimeoutError" } },
	])("maps $label to its outcome", ({ error, outcome }) => {
		expect(twilioSendOutcomeOf(error)).toStrictEqual(outcome);
	});
});

describe("Twilio callbacks", () => {
	it("parse status and inbound callbacks, and recognise opt-out keywords", () => {
		expect(TwilioStatusCallbackSchema.parse({ MessageSid: "SM1", MessageStatus: "delivered" })).toStrictEqual({ MessageSid: "SM1", MessageStatus: "delivered" });
		expect(TwilioInboundMessageSchema.safeParse({ From: "+6012" }).success).toBe(false);
		expect([" stop ", "Quit", "STOP please"].map(isTwilioOptOut)).toStrictEqual([true, true, false]);
	});

	it("verify X-Twilio-Signature over the URL and the sorted form fields", () => {
		const url = "https://api.acme.test/v1/webhooks/twilio/status";
		const signature = createHmac("sha1", "token").update(`${url}MessageSidSM1MessageStatusdelivered`).digest("base64");
		const verifier = twilioWebhookVerifier("token", url);
		const rawBody = Buffer.from("MessageStatus=delivered&MessageSid=SM1");
		expect(verifier.verify({ rawBody, headers: { "x-twilio-signature": signature } })).toStrictEqual({ verdict: "VALID" });
		expect(verifier.verify({ rawBody, headers: { "x-twilio-signature": "forged" } }).verdict).not.toBe("VALID");
	});
});
