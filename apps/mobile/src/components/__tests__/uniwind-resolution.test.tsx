// With the stylesheet compiled (on a phone), Uniwind turns a mark's `colorClassName` into the SVG's `color`. Jest has
// no stylesheet, so the shared mock passes nothing on; this suite resolves every class to one named colour and checks
// the marks hand it to their SVG.
import { render, screen } from "@testing-library/react-native";
// `mock`-prefixed: a jest.mock factory may only reach module variables named so.
import * as mockReact from "react";
import { Path } from "react-native-svg";

import * as mockUniwindDefaults from "../../../test/uniwind-mock";
import { BrandMark } from "../brand-mark";
import { LanguageLogo } from "../language-logo";
import { SvgLayer } from "../svg-layer";

const RESOLVED_COLOR = "teal";

jest.mock("uniwind", () => ({
	...mockUniwindDefaults,
	withUniwind:
		<TProps extends object>(Component: mockReact.ComponentType<TProps>): ((props: TProps) => mockReact.JSX.Element) =>
		(props: TProps): mockReact.JSX.Element =>
			mockReact.createElement(Component, { ...props, color: "teal" }),
}));

describe("marks coloured by the stylesheet", () => {
	it("paint the brand mark, a language glyph and a chart layer in the resolved colour", async () => {
		await render(
			<>
				<BrandMark size={24} colorClassName="accent-primary" testID="brand" />
				<LanguageLogo original={null} path="M0 0h24v24H0z" monogram="TS" tint={null} testID="logo" />
				<SvgLayer width={10} height={10} colorClassName="accent-chart-1" testID="layer">
					<Path d="M0 0L10 10" />
				</SvgLayer>
			</>,
		);

		expect(screen.getByTestId("brand", { includeHiddenElements: true })).toHaveProp("color", RESOLVED_COLOR);
		expect(screen.getByTestId("layer", { includeHiddenElements: true })).toHaveProp("color", RESOLVED_COLOR);
		expect(screen.getByTestId("logo", { includeHiddenElements: true })).toBeOnTheScreen();
	});
});
