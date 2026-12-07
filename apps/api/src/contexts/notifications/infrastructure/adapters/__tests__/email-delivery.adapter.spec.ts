import { EmailRenderContextSchema } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestTypedConfig, type TestEnv } from "../../../../../../e2e/support/test-api-env";
import { RequestContextService } from "../../../../../platform/infrastructure/context/request-context";
import { LogService } from "@kit/logging";
import { requestLogFieldsSource } from "../../../../../platform/infrastructure/logging/logs.module";
import { EmailDeliveryFailure } from "../../../application/ports/email-delivery.port";
import { AdminAlertEmailTemplate } from "../../../domain/templates/admin-alert-email.template";
import { NotificationEmailTemplate } from "../../../domain/templates/notification-email.template";
import { EmailDeliveryAdapter, listUnsubscribeHeaders } from "../email-delivery.adapter";
import { EmailTransport, EmailTransportError, type EmailDeliveryReceipt, type OutboundEmail } from "../transports/email-transport";

const EMAIL_LOG_ID = "6b1f3e2a-9c4d-4e5f-8a7b-1c2d3e4f5a6b";
const RENDER = EmailRenderContextSchema.parse({ appName: "Kit", appUrl: "https://app.example.com", supportEmail: "support@example.com" });

/** A provider that answers each call with the next scripted outcome ("hang" never resolves). */
class ScriptedTransport extends EmailTransport {
	public readonly provider = "resend";
	public readonly sent: OutboundEmail[] = [];

	public constructor(private readonly outcomes: (EmailDeliveryReceipt | Error | "hang")[]) {
		super();
	}

	public deliver(email: OutboundEmail): Promise<EmailDeliveryReceipt> {
		this.sent.push(email);
		const outcome = this.outcomes.shift() ?? { providerMessageId: "msg-1", resendId: "resend-1" };
		if (outcome === "hang") {
			return new Promise<EmailDeliveryReceipt>((): void => undefined);
		}
		return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
	}
}

function adapter(transport: ScriptedTransport, env: TestEnv = {}): EmailDeliveryAdapter {
	return new EmailDeliveryAdapter(
		createTestTypedConfig({ EMAIL_TIMEOUT_MS: "100", ...env }),
		new LogService(requestLogFieldsSource(new RequestContextService())),
		transport,
		RENDER,
	);
}

describe("listUnsubscribeHeaders", () => {
	it("names the one-click endpoint, and nothing without links", () => {
		expect(listUnsubscribeHeaders(null)).toEqual({});
		expect(listUnsubscribeHeaders({ oneClickUrl: "https://api.example.com/u/1", pageUrl: "https://example.com/u/1" })).toEqual({
			"List-Unsubscribe": "<https://api.example.com/u/1>",
			"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
		});
	});
});

const template = (): AdminAlertEmailTemplate => new AdminAlertEmailTemplate({ to: "ops@example.com", title: "Alert", message: "Body" });

const withFile = (): NotificationEmailTemplate =>
	new NotificationEmailTemplate({
		to: "jamie@example.com",
		subject: "Your statement",
		eyebrow: "Statement",
		heading: "Your statement",
		paragraphs: ["It is attached."],
		attachmentName: "statement.pdf",
		attachmentUrl: "https://cdn.example.com/statement.pdf",
	});

describe("EmailDeliveryAdapter attachments", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("sends the file itself inside the email, not only a link to it", async () => {
		vi.stubGlobal("fetch", (): Promise<Response> => Promise.resolve(new Response("%PDF-demo", { headers: { "content-type": "application/pdf" } })));
		const transport = new ScriptedTransport([]);

		await adapter(transport).deliver(EMAIL_LOG_ID, withFile());

		expect(transport.sent.at(0)?.attachments).toEqual([
			{ filename: "statement.pdf", contentType: "application/pdf", contentBase64: Buffer.from("%PDF-demo").toString("base64") },
		]);
	});

	it("sends a file whose server names no type as plain bytes", async () => {
		vi.stubGlobal("fetch", (): Promise<Response> => Promise.resolve(new Response(new Uint8Array([1, 2, 3]))));
		const transport = new ScriptedTransport([]);

		await adapter(transport).deliver(EMAIL_LOG_ID, withFile());

		expect(transport.sent.at(0)?.attachments).toMatchObject([{ filename: "statement.pdf", contentType: "application/octet-stream" }]);
	});

	it("still sends the email, with its link, when the file cannot be fetched", async () => {
		vi.stubGlobal("fetch", (): Promise<Response> => Promise.resolve(new Response("gone", { status: 404 })));
		const transport = new ScriptedTransport([]);

		await adapter(transport).deliver(EMAIL_LOG_ID, withFile());

		expect(transport.sent.at(0)?.attachments).toEqual([]);
		expect(transport.sent.at(0)?.html).toContain("https://cdn.example.com/statement.pdf");
	});

	it("attaches nothing to an email with no file", async () => {
		const transport = new ScriptedTransport([]);

		await adapter(transport).deliver(EMAIL_LOG_ID, template());

		expect(transport.sent.at(0)?.attachments).toEqual([]);
	});
});

describe("EmailDeliveryAdapter", () => {
	it("makes the provider call idempotent by the email log id, with the rendered template", async () => {
		const transport = new ScriptedTransport([]);

		await expect(adapter(transport).deliver(EMAIL_LOG_ID, template())).resolves.toEqual({ providerMessageId: "msg-1", resendId: "resend-1", deliveredTo: "ops@example.com" });
		expect(transport.sent.map((email) => [email.emailLogId, email.to, email.subject])).toEqual([[EMAIL_LOG_ID, "ops@example.com", "[Admin] Alert"]]);
		expect(transport.sent.at(0)?.html).toContain("Alert");
	});

	it("redirects every email to EMAIL_TEST_TO", async () => {
		const transport = new ScriptedTransport([]);

		await expect(adapter(transport, { EMAIL_TEST_TO: "inbox@example.com" }).deliver(EMAIL_LOG_ID, template())).resolves.toMatchObject({ deliveredTo: "inbox@example.com" });
	});

	it("cuts a hung call off as a retryable timeout (the same idempotency key makes the retry a replay)", async () => {
		await expect(adapter(new ScriptedTransport(["hang"])).deliver(EMAIL_LOG_ID, template())).rejects.toEqual(expect.objectContaining({ reason: "timeout", retryable: true }));
	});

	it.each([
		["rate-limited", { reason: "rate-limited", retryable: false }],
		["rejected", { reason: "api-error", retryable: false }],
		["transient", { reason: "api-error", retryable: true }],
	] satisfies [EmailTransportError["kind"], Pick<EmailDeliveryFailure, "reason" | "retryable">][])("classifies a %s provider failure", async (kind, expected) => {
		const failure = adapter(new ScriptedTransport([new EmailTransportError("provider said no", kind)])).deliver(EMAIL_LOG_ID, template());

		await expect(failure).rejects.toBeInstanceOf(EmailDeliveryFailure);
		await expect(failure).rejects.toMatchObject(expected);
	});

	it("treats an unexpected error as retryable", async () => {
		await expect(adapter(new ScriptedTransport([new Error("socket hang up")])).deliver(EMAIL_LOG_ID, template())).rejects.toMatchObject({
			reason: "api-error",
			retryable: true,
		});
	});
});
