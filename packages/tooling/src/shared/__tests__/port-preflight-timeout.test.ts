// A port whose connection attempt neither succeeds nor fails before the probe's timeout counts as free.
// A real socket can't be made to hang on every machine, so the socket here times out at once.
import { EventEmitter } from "node:events";

import { describe, expect, it, vi } from "vitest";

class SilentSocket extends EventEmitter {
	public setTimeout(_timeoutMs: number, onTimeout: () => void): this {
		queueMicrotask(onTimeout);
		return this;
	}

	public destroy(): this {
		return this;
	}
}

vi.mock("node:net", () => ({ default: { connect: (): SilentSocket => new SilentSocket() } }));

const { acceptsConnections } = await import("../port-preflight.ts");

describe("acceptsConnections, no answer", () => {
	it("is false when the probe times out", async () => {
		await expect(acceptsConnections("127.0.0.1", 1, 1)).resolves.toBe(false);
	});
});
