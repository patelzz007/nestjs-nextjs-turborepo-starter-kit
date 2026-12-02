import { describe, expect, it, vi } from "vitest";

import { readBroadcastIdParam } from "../route-params";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
	notFound: (): void => {
		throw new Error("NEXT_NOT_FOUND");
	},
}));

const BROADCAST_ID = "0193f2c4-0000-7000-8000-0000000000b1";

describe("readBroadcastIdParam", () => {
	it("reads a broadcast id from the route", async () => {
		await expect(readBroadcastIdParam({ params: Promise.resolve({ id: BROADCAST_ID }) })).resolves.toBe(BROADCAST_ID);
	});

	it("answers 404 for anything that is not a broadcast id", async () => {
		await expect(readBroadcastIdParam({ params: Promise.resolve({ id: "not-an-id" }) })).rejects.toThrow("NEXT_NOT_FOUND");
	});
});
