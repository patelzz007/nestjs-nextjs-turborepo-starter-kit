import { renderHook, render, screen } from "@testing-library/react-native";
import * as React from "react";

import * as mockUniwindDefaults from "../../../../test/uniwind-mock";
import { Empty13Example } from "../examples/empty/empty-13";
import { Empty14Example } from "../examples/empty/empty-14";
import { Empty17Example } from "../examples/empty/empty-17";
import { Empty18Example } from "../examples/empty/empty-18";
import { Empty19Example } from "../examples/empty/empty-19";
import { Empty20Example } from "../examples/empty/empty-20";
import { IllustrationFade, useIllustrationColors } from "../examples/empty/illustration";

/** The colours the stylesheet resolves, per CSS variable; empty until it has. */
const mockColors: { current: Readonly<Record<string, string>> } = { current: {} };

jest.mock("uniwind", () => ({
	...mockUniwindDefaults,
	useCSSVariable: (name: string): string | undefined => mockColors.current[name],
}));

const RESOLVED: Readonly<Record<string, string>> = {
	"--color-primary": "#1e293b",
	"--color-muted": "#f1f5f9",
	"--color-muted-foreground": "#606f85",
	"--color-border": "#e2e8f0",
	"--color-background": "#ffffff",
	"--color-destructive": "#e5484d",
};

describe("the empty-state drawings' colours", () => {
	it("are the theme's, once the stylesheet resolves them", async () => {
		mockColors.current = RESOLVED;
		const { result } = await renderHook(useIllustrationColors);
		expect(result.current).toEqual({
			primary: "#1e293b",
			muted: "#f1f5f9",
			mutedForeground: "#606f85",
			border: "#e2e8f0",
			background: "#ffffff",
			destructive: "#e5484d",
		});
	});

	it("are nothing while any one is unresolved, so nothing is drawn in a wrong colour", async () => {
		mockColors.current = Object.fromEntries(Object.entries(RESOLVED).filter(([name]: readonly [string, string]): boolean => name !== "--color-border"));
		const { result } = await renderHook(useIllustrationColors);
		expect(result.current).toBeNull();
	});

	it.each([
		{ name: "Empty13Example", example: <Empty13Example /> },
		{ name: "Empty14Example", example: <Empty14Example /> },
		{ name: "Empty17Example", example: <Empty17Example /> },
		{ name: "Empty18Example", example: <Empty18Example /> },
		{ name: "Empty19Example", example: <Empty19Example /> },
		{ name: "Empty20Example", example: <Empty20Example /> },
	])("leave $name's drawing out until the colours resolve", async ({ example }: { readonly example: React.JSX.Element }) => {
		mockColors.current = {};
		const { toJSON } = await render(example);
		expect(JSON.stringify(toJSON())).not.toContain("RNSVGSvgView");
		mockColors.current = RESOLVED;
		const drawn = await render(example);
		expect(JSON.stringify(drawn.toJSON())).toContain("RNSVGSvgView");
	});

	it("fade into the background, or draw no fade before the background resolves", async () => {
		mockColors.current = RESOLVED;
		await render(<IllustrationFade className="h-8" />);
		expect(screen.toJSON()).not.toBeNull();
		mockColors.current = {};
		const { toJSON } = await render(<IllustrationFade className="h-8" />);
		expect(JSON.stringify(toJSON())).not.toContain("illustration-fade");
	});
});
