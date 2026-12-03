// Text helpers shared by what the hooks draw. `Tint` is the only thing that knows about colour.
import { stripVTControlCharacters } from "node:util";

/** Colours the text; the identity when colour is off. */
export interface Tint {
	readonly title: (text: string) => string;
	readonly active: (text: string) => string;
	readonly pass: (text: string) => string;
	readonly fail: (text: string) => string;
	readonly warn: (text: string) => string;
	readonly quiet: (text: string) => string;
}

const ELLIPSIS = "…";
const BAR_FILLED = "▰";
const BAR_EMPTY = "▱";
const NUMBER_FORMAT = new Intl.NumberFormat("en-US");
const PACKAGE_SCOPE = /^@[^/]+\//u;

/** Keeps the end of a path, the part that names the file. */
export function fitStart(text: string, width: number): string {
	if (width <= 0) {
		return "";
	}
	return text.length <= width ? text : `${ELLIPSIS}${text.slice(text.length - width + 1)}`;
}

export function fitEnd(text: string, width: number): string {
	if (width <= 0) {
		return "";
	}
	return text.length <= width ? text : `${text.slice(0, width - 1)}${ELLIPSIS}`;
}

export function formatCount(count: number): string {
	return NUMBER_FORMAT.format(count);
}

export function plural(count: number, noun: string): string {
	return `${formatCount(count)} ${noun}${count === 1 ? "" : "s"}`;
}

/** Pads text that may already be coloured: colour codes take no room on screen, so `padEnd` would count them. */
export function padVisible(text: string, width: number): string {
	return `${text}${" ".repeat(Math.max(width - stripVTControlCharacters(text).length, 0))}`;
}

/** A bar `width` cells long, filled to `fraction` (held between 0 and 1). */
export function meter(fraction: number, width: number): string {
	const filled = Math.min(Math.round(Math.min(Math.max(fraction, 0), 1) * width), width);
	return `${BAR_FILLED.repeat(filled)}${BAR_EMPTY.repeat(width - filled)}`;
}

/** A package's name without its scope, which every package in a repository tends to share. */
export function shortPackage(name: string): string {
	return name.replace(PACKAGE_SCOPE, "");
}
