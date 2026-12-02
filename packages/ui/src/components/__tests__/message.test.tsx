// @vitest-environment jsdom
// A conversation turn: a group of turns, each on the start side unless the sender's own, with its avatar, header,
// content and footer in their slots.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Message, MessageAvatar, MessageContent, MessageFooter, MessageGroup, MessageHeader } from "../message";

afterEach((): void => {
	cleanup();
});

describe("Message", () => {
	it("draws a turn on the start side by default, with every part in its slot", () => {
		render(
			<MessageGroup size="sm" className="mt-2">
				<Message>
					<MessageAvatar>AL</MessageAvatar>
					<MessageContent>
						<MessageHeader>Ada</MessageHeader>
						<p>Hello</p>
						<MessageFooter>Read</MessageFooter>
					</MessageContent>
				</Message>
			</MessageGroup>,
		);

		const group = screen.getByText("Hello").closest<HTMLElement>("[data-slot=message-group]");
		expect(group?.className).toContain("mt-2");
		expect(screen.getByText("Hello").closest<HTMLElement>("[data-slot=message]")?.dataset.align).toBe("start");
		expect(screen.getByText("AL").dataset.slot).toBe("message-avatar");
		expect(screen.getByText("Ada").dataset.slot).toBe("message-header");
		expect(screen.getByText("Read").dataset.slot).toBe("message-footer");
		expect(screen.getByText("Hello").parentElement?.dataset.slot).toBe("message-content");
	});

	it("puts the sender's own turn on the end side", () => {
		render(
			<Message align="end">
				<MessageContent>Sent</MessageContent>
			</Message>,
		);

		expect(screen.getByText("Sent").closest<HTMLElement>("[data-slot=message]")?.dataset.align).toBe("end");
	});
});
