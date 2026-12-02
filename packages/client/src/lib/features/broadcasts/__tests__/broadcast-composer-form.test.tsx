// @vitest-environment jsdom
// The broadcast composer: what it shows, what it sends to `onSave` (the real draft builder decides validity), and
// how its messages follow the sender's edits once they tried to save. The rich-text editor is a probe that writes
// a paragraph (the real one is broadcast-body-editor.test.tsx's).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { BroadcastDraftInput } from "@workspace/shared";
import type { DatePickerProps } from "@workspace/ui/components/date-picker";
import type { TimePickerProps } from "@workspace/ui/components/time-picker";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { useCallback, type JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	BroadcastComposerForm,
	type BroadcastAudienceSlot,
	type BroadcastComposerCopy,
	type BroadcastMessageValues,
	type BroadcastSaveIntent,
} from "../broadcast-composer-form";
import { buildBroadcastDraft, type BroadcastDraftResult } from "../broadcast-draft";
import type { BroadcastBodyEditorProps } from "../broadcast-body-editor";

/** Stands in for the editor: one button that writes a paragraph. */
function EditorProbe({ onChange }: BroadcastBodyEditorProps): JSX.Element {
	const handleWrite = useCallback((): void => {
		onChange({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Fresh croissants today" }] }] });
	}, [onChange]);
	return (
		<button type="button" onClick={handleWrite}>
			Write the message
		</button>
	);
}

vi.mock("../broadcast-body-editor", () => ({ default: EditorProbe }));

/** Stands in for the kit's date picker: one button that picks a day. */
function DatePickerProbe({ onValueChange }: Pick<DatePickerProps, "onValueChange">): JSX.Element {
	const pick = useCallback((): void => {
		onValueChange?.("2099-02-01");
	}, [onValueChange]);
	return (
		<button type="button" onClick={pick}>
			pick 2099-02-01
		</button>
	);
}

/** Stands in for the kit's time picker: a time with seconds (the composer keeps hours and minutes), or none. */
function TimePickerProbe({ onValueChange }: Pick<TimePickerProps, "onValueChange">): JSX.Element {
	const pick = useCallback((): void => {
		onValueChange?.("10:15:30");
	}, [onValueChange]);
	const clear = useCallback((): void => {
		onValueChange?.(null);
	}, [onValueChange]);
	return (
		<span>
			<button type="button" onClick={pick}>
				pick 10:15
			</button>
			<button type="button" onClick={clear}>
				clear time
			</button>
		</span>
	);
}

vi.mock("@workspace/ui/components/date-picker", () => ({ DatePicker: DatePickerProbe }));
vi.mock("@workspace/ui/components/time-picker", () => ({ TimePicker: TimePickerProbe }));

/** The audience section: the error, if any, and a control that changes the composer's values (as a real audience does). */
function AudienceProbe({ error, onChange }: BroadcastAudienceSlot<BroadcastMessageValues>): JSX.Element {
	const retitle = useCallback((): void => {
		onChange({ title: "Set by the audience" });
	}, [onChange]);
	return (
		<>
			<p>{error ?? "Everyone"}</p>
			<button type="button" onClick={retitle}>
				audience change
			</button>
		</>
	);
}

function renderAudience(slot: BroadcastAudienceSlot<BroadcastMessageValues>): JSX.Element {
	return <AudienceProbe {...slot} />;
}

const COPY: BroadcastComposerCopy = {
	titlePlaceholder: "A short title",
	bodyPlaceholder: "Write to your customers",
	audienceTitle: "Who gets it",
	audienceDescription: "Your customers.",
	deliveryDescription: "Pick how and when.",
	atTimeHint: "In your store's time zone.",
	recipientLocalHint: "At this time wherever each customer is.",
	recipientLocalLabel: "At their local time",
	previewHeading: "What they will see",
};

const INITIAL: BroadcastMessageValues = { title: "", body: null, channels: ["IN_APP"], timing: "now", sendDate: "2099-01-01", sendTime: "09:00" };

function toDraft(values: BroadcastMessageValues, now: number): BroadcastDraftResult {
	return buildBroadcastDraft(
		{
			title: values.title,
			body: values.body,
			channels: values.channels,
			schedule: values,
			audience: { kind: "platform-users", surfaces: ["CUSTOMER"], signedUpAfter: null, tenantStates: null },
			category: "MARKETING",
			audienceProblem: null,
		},
		"UTC",
		now,
	);
}

interface ComposerOptions {
	readonly sendDisabledReason?: string | null;
	readonly isSaving?: boolean;
	readonly savingIntent?: BroadcastSaveIntent;
}

function renderComposer(onSave: (draft: BroadcastDraftInput, intent: BroadcastSaveIntent) => void, options: ComposerOptions = {}): void {
	render(
		<UiKitTestProviders>
			<BroadcastComposerForm
				initialValues={INITIAL}
				copy={COPY}
				toDraft={toDraft}
				renderAudience={renderAudience}
				sendDisabledReason={options.sendDisabledReason ?? null}
				isSaving={options.isSaving ?? false}
				savingIntent={options.savingIntent}
				onSave={onSave}
				cancel={<a href="/broadcasts">Cancel</a>}
			/>
		</UiKitTestProviders>,
	);
}

async function writeBody(): Promise<void> {
	fireEvent.click(await screen.findByRole("button", { name: "Write the message" }));
}

afterEach((): void => {
	cleanup();
});

describe("BroadcastComposerForm", () => {
	it("previews an empty broadcast with placeholders, and says nothing is wrong before a save", async () => {
		renderComposer(vi.fn());

		expect(screen.getByText("Your title")).toBeTruthy();
		expect(screen.getByText("Your message appears here as you write.")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
		await screen.findByRole("button", { name: "Write the message" });
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("names what is missing once a save was tried, and clears each as it is fixed", () => {
		const onSave = vi.fn<(draft: BroadcastDraftInput, intent: BroadcastSaveIntent) => void>();
		renderComposer(onSave);

		fireEvent.click(screen.getByRole("button", { name: "Save draft" }));

		expect(onSave).not.toHaveBeenCalled();
		expect(screen.getByText("Give it a title.")).toBeTruthy();
		expect(screen.getByText("Write the message.")).toBeTruthy();
		expect(screen.getByLabelText("Title").getAttribute("aria-invalid")).toBe("true");

		fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Weekend offer" } });
		expect(screen.queryByText("Give it a title.")).toBeNull();
		expect(screen.getByText("Weekend offer")).toBeTruthy();
	});

	it("saves the draft, or sends it, with the button that was pressed", async () => {
		const onSave = vi.fn<(draft: BroadcastDraftInput, intent: BroadcastSaveIntent) => void>();
		renderComposer(onSave);
		fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Weekend offer" } });
		await writeBody();
		expect(screen.getByText("Fresh croissants today")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
		fireEvent.click(screen.getByRole("button", { name: "Send" }));

		expect(onSave.mock.calls.map((call) => call.at(1))).toEqual(["draft", "send"]);
		expect(onSave.mock.calls.at(0)?.at(0)).toMatchObject({ title: "Weekend offer", channels: ["IN_APP"], sendMode: "INSTANT", sendAt: null });
	});

	it("asks for at least one channel, keeping the chosen ones in their listed order", async () => {
		const onSave = vi.fn<(draft: BroadcastDraftInput, intent: BroadcastSaveIntent) => void>();
		renderComposer(onSave);
		fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Weekend offer" } });
		await writeBody();
		const [inApp, second] = screen.getAllByRole("checkbox");
		if (inApp === undefined || second === undefined) {
			throw new Error("Expected two channels at least");
		}

		fireEvent.click(inApp);
		fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
		expect(screen.getByText("Choose at least one way to send it.")).toBeTruthy();

		fireEvent.click(second);
		fireEvent.click(inApp);
		fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
		const [draft] = onSave.mock.lastCall ?? [];
		expect(draft?.channels.at(0)).toBe("IN_APP");
		expect(draft?.channels).toHaveLength(2);
	});

	it("schedules it at a set time, showing the date and time to pick", async () => {
		const onSave = vi.fn<(draft: BroadcastDraftInput, intent: BroadcastSaveIntent) => void>();
		renderComposer(onSave);
		fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Weekend offer" } });
		await writeBody();

		fireEvent.click(screen.getByRole("radio", { name: /At a set time/u }));
		await waitFor((): void => {
			expect(screen.getByText("Date")).toBeTruthy();
		});
		fireEvent.click(screen.getByRole("button", { name: "Schedule" }));

		expect(onSave.mock.lastCall?.at(0)).toMatchObject({ sendMode: "INSTANT", sendAt: Date.UTC(2099, 0, 1, 9) });

		fireEvent.click(screen.getByRole("radio", { name: /At their local time/u }));
		fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
		expect(onSave.mock.lastCall?.at(0)).toMatchObject({ sendMode: "RECIPIENT_LOCAL_TIME", localSendAt: Date.UTC(2099, 0, 1, 9) });
	});

	it("takes the picked day and the picked time (to the minute), and keeps the time when the picker clears", async () => {
		const onSave = vi.fn<(draft: BroadcastDraftInput, intent: BroadcastSaveIntent) => void>();
		renderComposer(onSave);
		fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Weekend offer" } });
		await writeBody();
		fireEvent.click(screen.getByRole("radio", { name: /At their local time/u }));

		fireEvent.click(await screen.findByRole("button", { name: "pick 2099-02-01" }));
		fireEvent.click(screen.getByRole("button", { name: "pick 10:15" }));
		fireEvent.click(screen.getByRole("button", { name: "clear time" }));
		fireEvent.click(screen.getByRole("button", { name: "Schedule" }));

		expect(onSave.mock.lastCall?.at(0)).toMatchObject({ sendMode: "RECIPIENT_LOCAL_TIME", localSendAt: Date.UTC(2099, 1, 1, 10, 15) });
	});

	it("lets the audience change the composer's values, and saves a draft when the form is submitted without a button", async () => {
		const onSave = vi.fn<(draft: BroadcastDraftInput, intent: BroadcastSaveIntent) => void>();
		renderComposer(onSave);
		await writeBody();

		fireEvent.click(screen.getByRole("button", { name: "audience change" }));
		const form = screen.getByLabelText("Title").closest("form");
		if (form === null) {
			throw new Error("The composer has no form");
		}
		fireEvent.submit(form);

		expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: "Set by the audience" }), "draft");
	});

	it("explains why sending is off, and shows which save is running", () => {
		renderComposer(vi.fn(), { sendDisabledReason: "Verify your store first.", isSaving: true, savingIntent: "send" });

		expect(screen.getByText("Verify your store first.")).toBeTruthy();
		expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sending…" }).disabled).toBe(true);
		expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save draft" }).disabled).toBe(true);
	});

	it("shows a draft save running", () => {
		renderComposer(vi.fn(), { isSaving: true, savingIntent: "draft" });

		expect(screen.getByRole("button", { name: "Saving…" })).toBeTruthy();
	});
});
