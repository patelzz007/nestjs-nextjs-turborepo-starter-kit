// @vitest-environment jsdom
// The inbox-style email preview on its own (it is controlled: the page owns the email, the width and the retry):
// its status line, the envelope over the message, the To line as typed (or a stand-in), the width switch, a
// placeholder while the first render runs, and a retry when it failed.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { EmailPreviewSchema } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmailInboxPreview, type EmailInboxPreviewProps, type EmailPreviewStatus } from "../email-inbox-preview";

const PREVIEW = EmailPreviewSchema.parse({
	key: "merchant-invite",
	label: "Merchant invite",
	description: "Invites a merchant",
	subject: "You're invited to RewardHub",
	to: "owner@example.com",
	previewText: "Set up your store in minutes",
	html: "<p>Welcome</p>",
	text: "Welcome",
	props: {},
});

function previewProps(fields: Partial<EmailInboxPreviewProps> = {}): EmailInboxPreviewProps {
	return { preview: PREVIEW, recipient: "owner@example.com", status: "live", device: "desktop", onDeviceChange: vi.fn(), onRetry: vi.fn(), ...fields };
}

function renderPreview(props: EmailInboxPreviewProps): void {
	render(<EmailInboxPreview {...props} />, { wrapper: ClientTestProviders });
}

afterEach((): void => {
	cleanup();
});

describe("EmailInboxPreview", () => {
	it.each<[EmailPreviewStatus, string]>([
		["loading", "Rendering preview…"],
		["updating", "Updating…"],
		["live", "Live preview"],
		["error", "Preview unavailable"],
	])("says the preview is %s", (status: EmailPreviewStatus, label: string): void => {
		renderPreview(previewProps({ status }));

		expect(screen.getByRole("status").textContent).toBe(label);
	});

	it("shows the envelope over the rendered message, with a link to the template", () => {
		renderPreview(previewProps({ templatesHref: "/emails/templates?key=merchant-invite" }));

		expect(screen.getByRole("heading", { name: "You're invited to RewardHub" })).toBeTruthy();
		expect(screen.getByText("owner@example.com")).toBeTruthy();
		expect(screen.getByText("Set up your store in minutes")).toBeTruthy();
		expect(screen.getByTitle("Merchant invite preview")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Open template" })).toBeTruthy();
	});

	it("names the recipient by role until one is typed, and offers no template link without access", () => {
		renderPreview(previewProps({ recipient: "" }));

		expect(screen.getByText("the merchant's email")).toBeTruthy();
		expect(screen.queryByRole("link", { name: "Open template" })).toBeNull();
	});

	it("switches between desktop and phone width", () => {
		const props = previewProps({ device: "mobile" });
		renderPreview(props);

		fireEvent.click(screen.getByRole("button", { name: "Desktop width" }));

		expect(props.onDeviceChange).toHaveBeenCalledWith("desktop");
	});

	it("keeps the width shown when its own button is pressed again", () => {
		const props = previewProps({ device: "mobile" });
		renderPreview(props);

		fireEvent.click(screen.getByRole("button", { name: "Phone width" }));

		expect(props.onDeviceChange).not.toHaveBeenCalled();
	});

	it("draws a placeholder at either width until the first render arrives", () => {
		renderPreview(previewProps({ preview: undefined, status: "loading", device: "mobile" }));
		expect(screen.queryByRole("heading")).toBeNull();
		expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
		cleanup();

		renderPreview(previewProps({ preview: undefined, status: "loading" }));
		expect(screen.queryByTitle("Merchant invite preview")).toBeNull();
	});

	it("offers a retry when the first render failed, and keeps the last email when a later one fails", () => {
		const props = previewProps({ preview: undefined, status: "error" });
		renderPreview(props);
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(props.onRetry).toHaveBeenCalledOnce();
		cleanup();

		renderPreview(previewProps({ status: "error", device: "mobile" }));
		expect(screen.getByTitle("Merchant invite preview")).toBeTruthy();
	});
});
