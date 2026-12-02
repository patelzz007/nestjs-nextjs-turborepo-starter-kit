// @vitest-environment node
// Each kit face declares its CSS variable and loads only font files that exist: a moved or renamed package would
// otherwise break only at `next build`. next/font/local is a build-time loader, so here it hands back what it was given.
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { bricolageGrotesque } from "../bricolage-grotesque";
import { geistMono } from "../geist-mono";
import { geistSans } from "../geist-sans";
import { jetBrainsMono } from "../jetbrains-mono";

vi.mock("next/font/local", () => ({ default: <TOptions>(options: TOptions): TOptions => options }));

/** What each face hands next/font/local: its files and its CSS variable. */
const LocalFontOptionsSchema = z.object({
	src: z.array(z.object({ path: z.string(), weight: z.string(), style: z.string() })),
	variable: z.string(),
});

/** The font modules sit one folder up from this test; their `path`s are relative to them. */
const FONTS_DIR = resolve(dirname(new URL(import.meta.url).pathname), "..");

const FACES: readonly (readonly [string, typeof geistSans, string])[] = [
	["Bricolage Grotesque", bricolageGrotesque, "--font-heading"],
	["Geist Mono", geistMono, "--font-mono"],
	["Geist Sans", geistSans, "--font-sans"],
	["JetBrains Mono", jetBrainsMono, "--font-code"],
];

describe("the kit's font faces", () => {
	it.each(FACES)("%s sets its CSS variable and loads files that exist", (_name, face, variable) => {
		const options = LocalFontOptionsSchema.parse(face);

		expect(options.variable).toBe(variable);
		expect(options.src.length).toBeGreaterThan(0);
		for (const file of options.src) {
			expect(existsSync(resolve(FONTS_DIR, file.path))).toBe(true);
		}
	});
});
