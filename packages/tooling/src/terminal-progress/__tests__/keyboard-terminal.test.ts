// The keyboard with a terminal to read: what it types arrives as keys, and closing gives the terminal back.
// The test runner may have no terminal (a hook, CI), so the terminal device here is a stand-in.
import { EventEmitter } from "node:events";
import type * as FileSystem from "node:fs";

import { describe, expect, it, vi } from "vitest";

class TerminalStandIn extends EventEmitter {
	public static last: TerminalStandIn | undefined;
	public rawMode: boolean | undefined;
	public destroyed = false;

	public constructor() {
		super();
		TerminalStandIn.last = this;
	}

	public setRawMode(mode: boolean): this {
		this.rawMode = mode;
		return this;
	}

	public destroy(): this {
		this.destroyed = true;
		return this;
	}
}

vi.mock("node:fs", async (importOriginal) => ({ ...(await importOriginal<typeof FileSystem>()), openSync: (): number => 0 }));
vi.mock("node:tty", () => ({ ReadStream: TerminalStandIn }));

const { openKeyboard } = await import("../keyboard.ts");

describe("openKeyboard, with a terminal", () => {
	it("hands each typed key over, and restores the terminal on close", () => {
		const keys: string[] = [];
		const keyboard = openKeyboard((key) => keys.push(key));
		const terminal = TerminalStandIn.last;

		terminal?.emit("data", Buffer.from("q"));
		keyboard?.close();

		expect(keys).toStrictEqual(["quit"]);
		expect(terminal?.rawMode).toBe(false);
		expect(terminal?.destroyed).toBe(true);
	});
});
