import { describe, expect, it } from "vitest";
import { z } from "zod";

import { PendingAttemptStore, type KeyValueStorage } from "../pending-attempt-store";

/** A storage of strings in memory, like `sessionStorage`. */
class MemoryStorage implements KeyValueStorage {
	public readonly items = new Map<string, string>();

	public getItem(key: string): string | null {
		return this.items.get(key) ?? null;
	}

	public setItem(key: string, value: string): void {
		this.items.set(key, value);
	}

	public removeItem(key: string): void {
		this.items.delete(key);
	}
}

const AttemptSchema = z.object({ binding: z.string().min(1), purpose: z.enum(["SIGN_IN", "LINK"]) });

describe("PendingAttemptStore", () => {
	it("keeps an attempt under its state with the prefix, and takes it back once", () => {
		const storage = new MemoryStorage();
		const store = new PendingAttemptStore(AttemptSchema, "social:", storage);

		store.remember("state-1", { binding: "b-1", purpose: "SIGN_IN" });

		expect([...storage.items.keys()]).toEqual(["social:state-1"]);
		expect(store.take("state-1")).toEqual({ binding: "b-1", purpose: "SIGN_IN" });
		expect(store.take("state-1")).toBeNull();
		expect(storage.items.size).toBe(0);
	});

	it("answers null for a state this tab did not start", () => {
		expect(new PendingAttemptStore(AttemptSchema, "social:", new MemoryStorage()).take("someone-else")).toBeNull();
	});

	it("treats a stored value that is not JSON, or not an attempt, as no attempt — and still removes it", () => {
		const storage = new MemoryStorage();
		const store = new PendingAttemptStore(AttemptSchema, "social:", storage);
		storage.setItem("social:not-json", "{");
		storage.setItem("social:wrong-shape", JSON.stringify({ binding: "", purpose: "SIGN_IN" }));

		expect(store.take("not-json")).toBeNull();
		expect(store.take("wrong-shape")).toBeNull();
		expect(storage.items.size).toBe(0);
	});
});
