import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text } from "react-native";

import { FieldSurfaceProvider } from "../../lib/field-surface";
import { Field } from "../field";
import { FloatingLabel, floatingLabelSlotVariants, floatingLabelTextVariants } from "../floating-label";
import { Input, resolveFloatingLabelTone } from "../input";
import { TextField } from "../text-field";

/** A measured resting place for the label: its top and height in the slot, in pt. */
const RESTING_TOP = 14;
const RESTING_HEIGHT = 20;

/** The label's laid-out width, in pt (any; only its top and height place it). */
const RESTING_WIDTH = 80;

async function measureLabel(testID: string): Promise<void> {
	await fireEvent(screen.getByTestId(testID), "layout", { nativeEvent: { layout: { x: 0, y: RESTING_TOP, width: RESTING_WIDTH, height: RESTING_HEIGHT } } });
}

describe("FloatingLabel", () => {
	it("stays hidden until its resting place is measured, then shows", async () => {
		await render(<FloatingLabel label="Email" raised={false} testID="label" />);

		expect(screen.getByTestId("label")).toHaveProp("className", expect.stringContaining("opacity-0"));
		await measureLabel("label");
		expect(screen.getByTestId("label")).toHaveProp("className", expect.not.stringContaining("opacity-0"));
	});

	it("keeps the same measurement when layout reports the same place again", async () => {
		await render(<FloatingLabel label="Email" raised testID="label" />);
		await measureLabel("label");
		await measureLabel("label");

		expect(screen.getByTestId("label")).toHaveTextContent("Email");
	});

	it("is drawn, never read: the control carries the field's name", async () => {
		await render(<FloatingLabel label="Email" raised={false} testID="label" nativeID="label-id" />);

		expect(screen.getByTestId("label")).toHaveProp("accessible", false);
		expect(screen.getByTestId("label")).toHaveProp("importantForAccessibility", "no");
		expect(screen.getByTestId("label")).toHaveProp("nativeID", "label-id");
	});

	it("rests centred on a single line and on the first line of several, inset like the field's text", () => {
		expect(floatingLabelSlotVariants({ size: "md", multiline: false })).toContain("justify-center");
		expect(floatingLabelSlotVariants({ size: "sm", multiline: true })).toContain("pt-2");
		expect(floatingLabelSlotVariants({ size: "md", multiline: true })).toContain("pt-3");
		expect(floatingLabelSlotVariants({ size: "lg", multiline: true })).toContain("pt-3.5");
		expect(floatingLabelSlotVariants({ size: "lg" })).toContain("inset-x-3");
	});

	it("takes the field's text size and the tone of its state", () => {
		expect(floatingLabelTextVariants({ size: "sm" })).toContain("text-body");
		expect(floatingLabelTextVariants({ size: "lg", tone: "focused" })).toContain("text-ring");
		expect(floatingLabelTextVariants({ tone: "error" })).toContain("text-destructive-foreground");
	});
});

describe("resolveFloatingLabelTone", () => {
	it("is the error colour on an invalid field, focused or not", () => {
		expect(resolveFloatingLabelTone("error", true)).toBe("error");
		expect(resolveFloatingLabelTone("error", false)).toBe("error");
	});

	it("is the focus colour while focused, muted otherwise", () => {
		expect(resolveFloatingLabelTone("default", true)).toBe("focused");
		expect(resolveFloatingLabelTone("default", false)).toBe("default");
	});
});

describe("a text field with a floating label", () => {
	it("draws the label inside the box instead of above it, still naming the control", async () => {
		await render(<TextField label="Email" value="" onChange={jest.fn()} testID="email" />);

		expect(screen.getByTestId("email-label")).toHaveTextContent("Email");
		expect(screen.getByLabelText("Email")).toBeOnTheScreen();
	});

	it("puts the label above the box when asked", async () => {
		await render(<TextField label="Email" value="" onChange={jest.fn()} testID="email" labelPlacement="above" />);

		expect(screen.queryByTestId("email-label")).toBeNull();
		expect(screen.getByText("Email")).toBeOnTheScreen();
	});

	it("shows the placeholder only while the field has focus", async () => {
		await render(<TextField label="Email" value="" onChange={jest.fn()} placeholder="you@example.com" testID="email" />);

		expect(screen.getByTestId("email").props.placeholder).toBeUndefined();
		await fireEvent(screen.getByTestId("email"), "focus");
		expect(screen.getByTestId("email")).toHaveProp("placeholder", "you@example.com");
		expect(screen.getByTestId("email-label")).toHaveProp("className", expect.stringContaining("text-ring"));
		await fireEvent(screen.getByTestId("email"), "blur");
		expect(screen.getByTestId("email").props.placeholder).toBeUndefined();
	});

	it("colours the label as an error on an invalid field", async () => {
		await render(<TextField label="Email" value="ada@" onChange={jest.fn()} error="Enter a valid email" testID="email" />);

		expect(screen.getByTestId("email-label")).toHaveProp("className", expect.stringContaining("text-destructive-foreground"));
	});

	it("shows a required star and an optional word in the label", async () => {
		await render(
			<>
				<Field label="Name" required labelPlacement="floating">
					<Input value="" onChange={jest.fn()} testID="name" />
				</Field>
				<Field label="Nickname" optional="optional" labelPlacement="floating">
					<Input value="" onChange={jest.fn()} testID="nickname" />
				</Field>
			</>,
		);

		expect(screen.getByTestId("name-label")).toHaveTextContent("Name *");
		expect(screen.getByTestId("nickname-label")).toHaveTextContent("Nickname (optional)");
	});

	it("keeps a trailing label-row item above a floating field", async () => {
		await render(
			<Field label="Password" labelPlacement="floating" labelTrailing={<Text>{"Forgot?"}</Text>}>
				<Input value="" onChange={jest.fn()} testID="password" />
			</Field>,
		);

		expect(screen.getByText("Forgot?")).toBeOnTheScreen();
		expect(screen.getByTestId("password-label")).toHaveTextContent("Password");
	});

	it("backs the raised label with the outlined field's surface fill, and leaves other looks unfilled", async () => {
		await render(
			<FieldSurfaceProvider surface="card">
				<Field label="Outlined" labelPlacement="floating">
					<Input value="x" onChange={jest.fn()} testID="outlined" />
				</Field>
				<Field label="Filled" labelPlacement="floating">
					<Input value="x" variant="filled" onChange={jest.fn()} testID="filled" />
				</Field>
			</FieldSurfaceProvider>,
		);

		expect(screen.getByTestId("outlined-label")).toHaveProp("className", expect.stringContaining("bg-card"));
		expect(screen.getByTestId("filled-label")).toHaveProp("className", expect.not.stringContaining("bg-card"));
	});

	it("draws the label beside a leading addon too, with no test id to name it after", async () => {
		await render(
			<Field label="Search" labelPlacement="floating">
				<Input value="" onChange={jest.fn()} leading={null} />
			</Field>,
		);

		expect(screen.getByText("Search")).toBeOnTheScreen();
	});

	it("draws no floating label for a control outside a field", async () => {
		await render(<Input value="" onChange={jest.fn()} testID="bare" />);

		expect(screen.queryByTestId("bare-label")).toBeNull();
	});
});
