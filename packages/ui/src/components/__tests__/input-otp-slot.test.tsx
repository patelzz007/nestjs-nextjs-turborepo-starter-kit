// @vitest-environment jsdom
// An OTP slot draws the character typed into its place; a slot whose index lies past the code's length (a layout that
// draws more boxes than the code has characters) stays an empty, inactive box rather than breaking the field.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../input-otp";

afterEach((): void => {
	cleanup();
});

describe("InputOTPSlot", () => {
	it("draws the typed character, and an empty inactive box past the code's length", () => {
		const { container } = render(
			<InputOTP maxLength={2} value="7" aria-label="Code">
				<InputOTPGroup>
					<InputOTPSlot index={0} />
					<InputOTPSlot index={1} />
					<InputOTPSlot index={2} />
				</InputOTPGroup>
			</InputOTP>,
		);
		const slots = [...container.querySelectorAll<HTMLElement>("[data-slot=input-otp-slot]")];
		const [typed, , beyond] = slots;

		expect(slots).toHaveLength(3);
		expect(typed?.textContent).toBe("7");
		expect(beyond?.textContent).toBe("");
		expect(beyond?.dataset.active).toBeUndefined();
	});

	it("shows a caret in the next empty slot while the field has focus", () => {
		const { container } = render(
			<InputOTP maxLength={2} aria-label="Code">
				<InputOTPGroup>
					<InputOTPSlot index={0} />
					<InputOTPSlot index={1} />
				</InputOTPGroup>
			</InputOTP>,
		);

		act((): void => {
			screen.getByRole("textbox").focus();
		});

		const [first] = container.querySelectorAll<HTMLElement>("[data-slot=input-otp-slot]");
		expect(first?.dataset.active).toBe("true");
		expect(first?.querySelector(".animate-caret-blink, [class*=caret-blink]")).not.toBeNull();
	});

	it("parts two groups of slots with a separator", () => {
		render(
			<InputOTP maxLength={2} aria-label="Code">
				<InputOTPGroup>
					<InputOTPSlot index={0} />
				</InputOTPGroup>
				<InputOTPSeparator />
				<InputOTPGroup>
					<InputOTPSlot index={1} />
				</InputOTPGroup>
			</InputOTP>,
		);

		expect(screen.getByRole("separator").dataset.slot).toBe("input-otp-separator");
	});
});
