// The less-travelled prop combinations of the small components: each case is a way a screen really uses them that
// the components' own suites do not draw.
import { fireEvent, render, screen } from "@testing-library/react-native";
import CheckIcon from "lucide-react-native/icons/check";
import FileIcon from "lucide-react-native/icons/file";
import * as React from "react";
import { Text, View } from "react-native";
import { z } from "zod";

import { Attachment } from "../attachment";
import { AvatarGroup } from "../avatar-group";
import { Badge } from "../badge";
import { Bubble } from "../bubble";
import { ButtonGroup, ButtonGroupSeparator, ButtonGroupText } from "../button-group";
import { Card } from "../card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../collapsible";
import { ICON_SIZES } from "../icon";
import { InputOTP } from "../input-otp";

/** A stand-in glyph that carries its name as a test id and its drawn size as a prop, so a case can read both. */
function mockGlyph(name: string): (props: { readonly size: number }) => React.JSX.Element {
	// `View` is read when the glyph draws, long after the imports have run.
	return function Glyph({ size }: { readonly size: number }): React.JSX.Element {
		return <View testID={`glyph-${name}`} accessibilityValue={{ now: size }} />;
	};
}

jest.mock("lucide-react-native/icons/check", () => ({ __esModule: true, default: mockGlyph("check") }));
jest.mock("lucide-react-native/icons/chevron-right", () => ({ __esModule: true, default: mockGlyph("chevron-right") }));
jest.mock("lucide-react-native/icons/file", () => ({ __esModule: true, default: mockGlyph("file") }));
jest.mock("lucide-react-native/icons/minus", () => ({ __esModule: true, default: mockGlyph("minus") }));

/** The drawn size of the stand-in glyph `name`. */
function glyphSize(name: string): number | undefined {
	return z.object({ now: z.number() }).parse(screen.getByTestId(`glyph-${name}`, { includeHiddenElements: true }).props.accessibilityValue).now;
}

function glyphShown(name: string): boolean {
	return screen.queryByTestId(`glyph-${name}`, { includeHiddenElements: true }) !== null;
}

const PHOTO = "https://example.com/receipt.jpg";

describe("Attachment edges", () => {
	it("stands a pressable file without a preview upright, with a large glyph", async () => {
		await render(<Attachment name="report.pdf" icon={FileIcon} orientation="vertical" onPress={jest.fn()} />);

		expect(glyphSize("file")).toBe(ICON_SIZES.lg);
		expect(screen.getByRole("button", { name: /report\.pdf/u }).props.className).toContain("gap-1.5");
	});

	it("dims a preview while the file is processed", async () => {
		await render(<Attachment name="receipt.jpg" imageUri={PHOTO} state="processing" />);

		const preview = screen.getAllByLabelText("receipt.jpg", { includeHiddenElements: true }).filter((element) => String(element.props.className).includes("size-full"));
		expect(preview.map((element) => String(element.props.className))).toEqual([expect.stringContaining("opacity-50")]);
	});
});

describe("AvatarGroup edges", () => {
	it("keys avatars given without keys by their place", async () => {
		await render(<AvatarGroup label="Two people">{[<Text key={null}>A</Text>, <Text key={null}>B</Text>]}</AvatarGroup>);

		expect(screen.getByLabelText("Two people")).toBeOnTheScreen();
	});
});

describe("Badge edges", () => {
	it("draws a small badge's glyph extra small", async () => {
		await render(<Badge label="Verified" size="sm" icon={CheckIcon} />);

		expect(glyphSize("check")).toBe(ICON_SIZES.xs);
	});
});

describe("Bubble edges", () => {
	it("draws a bubble with no text (only what it holds)", async () => {
		await render(
			<Bubble testID="bubble">
				<Text>📎</Text>
			</Bubble>,
		);

		expect(screen.getByText("📎")).toBeOnTheScreen();
	});
});

describe("ButtonGroup edges", () => {
	it("draws a text cell outlined with its glyph, and a plain separator", async () => {
		await render(
			<ButtonGroup>
				<ButtonGroupText label="12" icon={CheckIcon} testID="count" />
				<ButtonGroupSeparator testID="separator" />
			</ButtonGroup>,
		);

		expect(screen.getByText("12")).toBeOnTheScreen();
		expect(glyphShown("check")).toBe(true);
		// Decorative: hidden from assistive tech, so it is found among the hidden elements.
		expect(screen.getByTestId("separator", { includeHiddenElements: true }).props.className).toContain("rounded-none");
	});
});

describe("Card edges", () => {
	it("draws a titled card without a description", async () => {
		await render(
			<Card title="Billing" testID="card">
				<Text>Paid in full</Text>
			</Card>,
		);

		expect(screen.getByText("Billing")).toBeOnTheScreen();
		expect(screen.getByText("Paid in full")).toBeOnTheScreen();
	});
});

describe("Collapsible edges", () => {
	it("points a closed start chevron right, draws the trigger's glyph, and an open plus as a minus", async () => {
		await render(
			<Collapsible open={false} onOpenChange={jest.fn()}>
				<CollapsibleTrigger label="Steps" indicator="chevron-start" icon={FileIcon} />
				<CollapsibleContent>
					<Text>Install</Text>
				</CollapsibleContent>
			</Collapsible>,
		);
		expect(glyphShown("chevron-right")).toBe(true);
		expect(glyphShown("file")).toBe(true);

		await render(
			<Collapsible open onOpenChange={jest.fn()}>
				<CollapsibleTrigger label="More" indicator="plus" />
				<CollapsibleContent>
					<Text>Hidden part</Text>
				</CollapsibleContent>
			</Collapsible>,
		);
		expect(glyphShown("minus")).toBe(true);
	});
});

describe("InputOTP edges", () => {
	it("keeps what is typed as it is when no normalizer is given, up to its length", async () => {
		const onChange = jest.fn();
		await render(<InputOTP accessibilityLabel="Code" value="" onChange={onChange} length={4} testID="otp" />);

		await fireEvent.changeText(screen.getByLabelText("Code"), "ab12cd");

		expect(onChange).toHaveBeenCalledWith("ab12");
	});
});
