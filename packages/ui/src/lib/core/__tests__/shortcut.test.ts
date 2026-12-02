// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { matchesShortcut, parseShortcut, type ShortcutSpec } from "../shortcut";

const NONE = { meta: false, ctrl: false, alt: false, shift: false };

describe("parseShortcut", () => {
	it.each([
		["⌘K", { key: "k", ...NONE, meta: true }],
		["⌃K", { key: "k", ...NONE, ctrl: true }],
		["⌥K", { key: "k", ...NONE, alt: true }],
		["⇧K", { key: "k", ...NONE, shift: true }],
		["⌘⇧P", { key: "p", ...NONE, meta: true, shift: true }],
		["⌘⌃⌥⇧X", { key: "x", meta: true, ctrl: true, alt: true, shift: true }],
	])("reads the symbol form %s", (label: string, expected: ShortcutSpec) => {
		expect(parseShortcut(label)).toEqual(expected);
	});

	it.each([
		["Ctrl+K", { key: "k", ...NONE, ctrl: true }],
		["Control+K", { key: "k", ...NONE, ctrl: true }],
		["Cmd+K", { key: "k", ...NONE, meta: true }],
		["Meta+K", { key: "k", ...NONE, meta: true }],
		["Alt+K", { key: "k", ...NONE, alt: true }],
		["Option+K", { key: "k", ...NONE, alt: true }],
		["Shift+K", { key: "k", ...NONE, shift: true }],
		["⌘+Shift+K", { key: "k", ...NONE, meta: true, shift: true }],
		["ctrl + alt + delete", { key: "delete", ...NONE, ctrl: true, alt: true }],
	])("reads the separated form %s, any case, spaces around the +", (label: string, expected: ShortcutSpec) => {
		expect(parseShortcut(label)).toEqual(expected);
	});

	it("reads a bare key with no modifier", () => {
		expect(parseShortcut("/")).toEqual({ key: "/", ...NONE });
	});

	it("lower-cases the key so it matches whatever case the event reports", () => {
		expect(parseShortcut("Ctrl+ENTER")?.key).toBe("enter");
	});

	it("takes the last key when a label names several (the one pressed with the modifiers)", () => {
		expect(parseShortcut("Ctrl+K+J")).toEqual({ key: "j", ...NONE, ctrl: true });
	});

	it.each([
		["an empty label", ""],
		["only spaces", "   "],
		["only separators", "+ +"],
		["only modifiers", "Ctrl+Shift"],
		["only modifier symbols", "⌘⇧"],
	])("refuses %s (no key to press)", (_case: string, label: string) => {
		expect(parseShortcut(label)).toBeUndefined();
	});
});

/** A keydown with `key` and the modifiers in `held` down. */
function keydown(key: string, held: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}): KeyboardEvent {
	return new KeyboardEvent("keydown", { key, ...held });
}

describe("matchesShortcut", () => {
	const commandK: ShortcutSpec = { key: "k", ...NONE, meta: true };

	it("matches the key with exactly its modifiers, whatever the key's case", () => {
		expect(matchesShortcut(keydown("k", { metaKey: true }), commandK)).toBe(true);
		expect(matchesShortcut(keydown("K", { metaKey: true }), commandK)).toBe(true);
	});

	it("does not match another key", () => {
		expect(matchesShortcut(keydown("j", { metaKey: true }), commandK)).toBe(false);
	});

	it("does not match without a required modifier", () => {
		expect(matchesShortcut(keydown("k"), commandK)).toBe(false);
	});

	const OTHER_MODIFIERS: readonly ("ctrlKey" | "altKey" | "shiftKey")[] = ["ctrlKey", "altKey", "shiftKey"];

	it.each(OTHER_MODIFIERS)("does not match with %s also held (another shortcut)", (extra) => {
		expect(matchesShortcut(keydown("k", { metaKey: true, [extra]: true }), commandK)).toBe(false);
	});

	it("matches a bare key only when no modifier is held", () => {
		const slash: ShortcutSpec = { key: "/", ...NONE };

		expect(matchesShortcut(keydown("/"), slash)).toBe(true);
		expect(matchesShortcut(keydown("/", { ctrlKey: true }), slash)).toBe(false);
	});
});
