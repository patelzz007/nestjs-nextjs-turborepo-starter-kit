import { describe, expect, it } from "vitest";
import { LIST_SLOT_INDEX } from "@workspace/shared";

import { contrastRatio, findContrastViolations, readCustomProperties, relativeLuminance } from "../color-contrast";

describe("color contrast", () => {
	it("matches the WCAG reference values for black and white", () => {
		expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
		expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
		expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
		expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
	});

	it("reads oklch() — white and black, and a mid grey", () => {
		expect(relativeLuminance("oklch(1 0 0)")).toBeCloseTo(1, 3);
		expect(relativeLuminance("oklch(0 0 0)")).toBeCloseTo(0, 5);
		// #777777 is oklch(0.5693 0 0); its WCAG contrast on white is 4.48.
		expect(contrastRatio("oklch(0.5693 0 0)", "#ffffff")).toBeCloseTo(4.48, 1);
	});

	it("rejects a colour notation it cannot measure", () => {
		expect(() => relativeLuminance("rgb(0 0 0)")).toThrow(/Unsupported colour notation/u);
	});

	it("reads a block's custom properties and resolves var() against the fallback", () => {
		const css = ":root {\n\t--a: #ffffff;\n\t--b: var(--a);\n}\n.dark {\n\t--a: #000000;\n\t--c: var(--b);\n}";
		const light = readCustomProperties(css, ":root");
		const dark = readCustomProperties(css, ".dark", light);

		expect(light.get("--b")).toBe("#ffffff");
		expect(dark.get("--a")).toBe("#000000");
		expect(dark.get("--c")).toBe("#ffffff");
		expect(() => readCustomProperties(css, ".missing")).toThrow(/No ".missing" block/u);
	});
});

/** Every tone of the palette as black text on a white fill — compliant, so a test can break one on purpose. */
const COMPLIANT_TONES: readonly [string, string][] = ["green", "blue", "yellow", "red", "orange", "teal", "violet"].flatMap((tone): [string, string][] => [
	[`--tone-${tone}`, "#000000"],
	[`--tone-${tone}-soft`, "#ffffff"],
]);

/** Surface text, links, every reward tier and the reward pairs, all compliant (black on white) — so a test can break one on purpose. */
const COMPLIANT_REWARDS_AND_SURFACES: readonly [string, string][] = [
	...["bronze", "silver", "gold", "platinum"].flatMap((tier): [string, string][] => [
		[`--tier-${tier}`, "#000000"],
		[`--tier-${tier}-soft`, "#ffffff"],
	]),
	["--reward", "#000000"],
	["--reward-soft", "#ffffff"],
	["--reward-solid", "#ffffff"],
	["--reward-solid-foreground", "#000000"],
	["--foreground", "#000000"],
	["--topbar", "#ffffff"],
	["--shell-frame", "#ffffff"],
	["--shell-panel", "#ffffff"],
	["--card-foreground", "#000000"],
	["--popover-foreground", "#000000"],
	["--link", "#000000"],
];

describe("findContrastViolations with an incomplete theme", () => {
	it("names the first token the theme does not declare", () => {
		expect(() => findContrastViolations(new Map())).toThrow(/^Token --\S+ is not declared$/u);
	});
});

describe("findContrastViolations", () => {
	it("names each pairing below its minimum", () => {
		const theme = new Map<string, string>([
			...COMPLIANT_TONES,
			...COMPLIANT_REWARDS_AND_SURFACES,
			["--background", "#ffffff"],
			["--card", "#ffffff"],
			["--popover", "#ffffff"],
			["--muted", "#ffffff"],
			["--sidebar", "#ffffff"],
			["--sidebar-accent", "#ffffff"],
			["--ring", "#eeeeee"],
			["--sidebar-ring", "#000000"],
			["--chart-1", "#000000"],
			["--chart-2", "#000000"],
			["--chart-3", "#000000"],
			["--chart-4", "#000000"],
			["--chart-5", "#000000"],
			["--search-mark-bg", "#000000"],
			["--search-mark-fg", "#ffffff"],
			["--muted-foreground", "#000000"],
			["--sidebar-foreground", "#000000"],
			["--sidebar-primary", "#000000"],
			["--sidebar-primary-foreground", "#ffffff"],
			["--sidebar-active", "#ffffff"],
			["--sidebar-active-foreground", "#000000"],
		]);

		const violations = findContrastViolations(theme);

		// The ring on every surface it can sit on: the page, cards, popovers, muted fills, the sidebar, and an inset shell's frame and panel.
		expect(violations).toHaveLength(7);
		expect(violations.every((line) => line.startsWith("--ring on "))).toBe(true);
	});

	it("holds every tone of the palette to text contrast on its own soft fill", () => {
		const theme = new Map<string, string>([
			...COMPLIANT_TONES,
			...COMPLIANT_REWARDS_AND_SURFACES,
			["--tone-yellow", "#dddd00"],
			["--background", "#ffffff"],
			["--card", "#ffffff"],
			["--popover", "#ffffff"],
			["--muted", "#ffffff"],
			["--sidebar", "#ffffff"],
			["--sidebar-accent", "#ffffff"],
			["--ring", "#000000"],
			["--sidebar-ring", "#000000"],
			["--chart-1", "#000000"],
			["--chart-2", "#000000"],
			["--chart-3", "#000000"],
			["--chart-4", "#000000"],
			["--chart-5", "#000000"],
			["--search-mark-bg", "#000000"],
			["--search-mark-fg", "#ffffff"],
			["--muted-foreground", "#000000"],
			["--sidebar-foreground", "#000000"],
			["--sidebar-primary", "#000000"],
			["--sidebar-primary-foreground", "#ffffff"],
			["--sidebar-active", "#ffffff"],
			["--sidebar-active-foreground", "#000000"],
		]);

		const violations = findContrastViolations(theme);

		expect(violations).toHaveLength(1);
		expect(violations[LIST_SLOT_INDEX.first]).toMatch(/^--tone-yellow on --tone-yellow-soft: /u);
	});

	it("holds sidebar nav labels to text contrast on the chrome, an inset shell's frame, a hovered row and the active row", () => {
		const theme = new Map<string, string>([
			...COMPLIANT_TONES,
			...COMPLIANT_REWARDS_AND_SURFACES,
			["--background", "#ffffff"],
			["--card", "#ffffff"],
			["--popover", "#ffffff"],
			["--muted", "#ffffff"],
			["--sidebar", "#ffffff"],
			["--sidebar-accent", "#ffffff"],
			["--ring", "#000000"],
			["--sidebar-ring", "#000000"],
			["--chart-1", "#000000"],
			["--chart-2", "#000000"],
			["--chart-3", "#000000"],
			["--chart-4", "#000000"],
			["--chart-5", "#000000"],
			["--search-mark-bg", "#000000"],
			["--search-mark-fg", "#ffffff"],
			["--muted-foreground", "#000000"],
			["--sidebar-foreground", "#aaaaaa"],
			["--sidebar-primary", "#000000"],
			["--sidebar-primary-foreground", "#333333"],
			["--sidebar-active", "#ffffff"],
			["--sidebar-active-foreground", "#000000"],
		]);

		const violations = findContrastViolations(theme);

		expect(violations).toEqual([
			expect.stringMatching(/^--sidebar-foreground on --sidebar: /u),
			expect.stringMatching(/^--sidebar-foreground on --shell-frame: /u),
			expect.stringMatching(/^--sidebar-foreground on --sidebar-accent: /u),
			expect.stringMatching(/^--sidebar-primary-foreground on --sidebar-primary: /u),
		]);
	});

	it("holds every reward tier to text contrast on its own soft fill, and the celebratory reward fill to its text", () => {
		const theme = new Map<string, string>([
			...COMPLIANT_TONES,
			...COMPLIANT_REWARDS_AND_SURFACES,
			["--tier-platinum", "#dddddd"],
			["--reward-solid-foreground", "#eeeeee"],
			["--background", "#ffffff"],
			["--card", "#ffffff"],
			["--popover", "#ffffff"],
			["--muted", "#ffffff"],
			["--sidebar", "#ffffff"],
			["--sidebar-accent", "#ffffff"],
			["--ring", "#000000"],
			["--sidebar-ring", "#000000"],
			["--chart-1", "#000000"],
			["--chart-2", "#000000"],
			["--chart-3", "#000000"],
			["--chart-4", "#000000"],
			["--chart-5", "#000000"],
			["--search-mark-bg", "#000000"],
			["--search-mark-fg", "#ffffff"],
			["--muted-foreground", "#000000"],
			["--sidebar-foreground", "#000000"],
			["--sidebar-primary", "#000000"],
			["--sidebar-primary-foreground", "#ffffff"],
			["--sidebar-active", "#ffffff"],
			["--sidebar-active-foreground", "#000000"],
		]);

		const violations = findContrastViolations(theme);

		expect(violations).toEqual([
			expect.stringMatching(/^--tier-platinum on --tier-platinum-soft: /u),
			expect.stringMatching(/^--reward-solid-foreground on --reward-solid: /u),
		]);
	});
	it("holds link text to text contrast on every surface a link sits on", () => {
		const theme = new Map<string, string>([
			...COMPLIANT_TONES,
			...COMPLIANT_REWARDS_AND_SURFACES,
			["--link", "#eeeeee"],
			["--background", "#ffffff"],
			["--card", "#ffffff"],
			["--popover", "#ffffff"],
			["--muted", "#ffffff"],
			["--sidebar", "#ffffff"],
			["--sidebar-accent", "#ffffff"],
			["--ring", "#000000"],
			["--sidebar-ring", "#000000"],
			["--chart-1", "#000000"],
			["--chart-2", "#000000"],
			["--chart-3", "#000000"],
			["--chart-4", "#000000"],
			["--chart-5", "#000000"],
			["--search-mark-bg", "#000000"],
			["--search-mark-fg", "#ffffff"],
			["--muted-foreground", "#000000"],
			["--sidebar-foreground", "#000000"],
			["--sidebar-primary", "#000000"],
			["--sidebar-primary-foreground", "#ffffff"],
			["--sidebar-active", "#ffffff"],
			["--sidebar-active-foreground", "#000000"],
		]);

		const violations = findContrastViolations(theme);

		expect(violations).toEqual([
			expect.stringMatching(/^--link on --background: /u),
			expect.stringMatching(/^--link on --card: /u),
			expect.stringMatching(/^--link on --popover: /u),
			expect.stringMatching(/^--link on --muted: /u),
		]);
	});
});
