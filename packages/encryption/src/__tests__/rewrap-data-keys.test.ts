import { describe, expect, it } from "vitest";

import { rewrapDataKeys, type RewrapSwapOutcome, type StoredWrappedKey, type WrappedKeyStore } from "../rewrap-data-keys";
import type { TenantKeyManagementPort, WrappedDataKey } from "../tenant-key-management.port";

const CURRENT = "kek/v2";
const OLD = "kek/v1";
const UNREADABLE = "kek/gone";

/** A KMS that wraps with the current KEK and refuses keys wrapped with a removed one. */
const KMS: TenantKeyManagementPort = {
	currentKeyId: (): string => CURRENT,
	wrapDataKey: (dataKey: Buffer): Promise<WrappedDataKey> => Promise.resolve({ kmsKeyId: CURRENT, wrappedKey: `wrapped:${dataKey.toString("utf8")}` }),
	unwrapDataKey: (wrapped: WrappedDataKey): Promise<Buffer> =>
		wrapped.kmsKeyId === UNREADABLE ? Promise.reject(new Error("KEK not configured")) : Promise.resolve(Buffer.from(wrapped.wrappedKey, "utf8")),
};

/** Keys in memory, paged by id; `lose` makes one key's swap lose the race. */
class InMemoryKeyStore implements WrappedKeyStore<StoredWrappedKey> {
	public readonly pages: (string | null)[] = [];

	public constructor(
		public keys: StoredWrappedKey[],
		private readonly _lose: ReadonlySet<string> = new Set<string>(),
	) {}

	public listNotWrappedWith(kmsKeyId: string, afterId: string | null, pageSize: number): Promise<readonly StoredWrappedKey[]> {
		this.pages.push(afterId);
		return Promise.resolve(
			this.keys
				.filter((key: StoredWrappedKey): boolean => key.kmsKeyId !== kmsKeyId && (afterId === null || key.id > afterId))
				.toSorted((left: StoredWrappedKey, right: StoredWrappedKey): number => left.id.localeCompare(right.id))
				.slice(0, pageSize),
		);
	}

	public swap(key: StoredWrappedKey, next: WrappedDataKey): Promise<RewrapSwapOutcome> {
		if (this._lose.has(key.id)) {
			return Promise.resolve("concurrently-updated");
		}
		this.keys = this.keys.map((each: StoredWrappedKey): StoredWrappedKey => (each.id === key.id ? { id: key.id, ...next } : each));
		return Promise.resolve("swapped");
	}
}

function key(id: string, kmsKeyId: string): StoredWrappedKey {
	return { id, kmsKeyId, wrappedKey: `dek-${id}` };
}

describe("rewrapDataKeys", () => {
	it("moves every key to the current KEK across pages, leaving keys already on it alone", async () => {
		const store = new InMemoryKeyStore([key("a", OLD), key("b", OLD), key("c", CURRENT), key("d", OLD)]);

		const summary = await rewrapDataKeys(KMS, store, 2);

		expect(summary).toStrictEqual({ targetKmsKeyId: CURRENT, rewrapped: 3, concurrentlyUpdated: 0, failures: [] });
		expect(store.keys.every((each: StoredWrappedKey): boolean => each.kmsKeyId === CURRENT)).toBe(true);
		// A full page reads on after its last id; a short page is the last.
		expect(store.pages).toStrictEqual([null, "b"]);
	});

	it("reports a key it cannot unwrap and one another process swapped first, and carries on", async () => {
		const unreadable = key("a", UNREADABLE);
		const store = new InMemoryKeyStore([unreadable, key("b", OLD), key("c", OLD)], new Set<string>(["b"]));

		const summary = await rewrapDataKeys(KMS, store, 10);

		expect(summary).toStrictEqual({ targetKmsKeyId: CURRENT, rewrapped: 1, concurrentlyUpdated: 1, failures: [{ key: unreadable, reason: "KEK not configured" }] });
	});

	it("does nothing when every key is current", async () => {
		await expect(rewrapDataKeys(KMS, new InMemoryKeyStore([key("a", CURRENT)]), 10)).resolves.toStrictEqual({
			targetKmsKeyId: CURRENT,
			rewrapped: 0,
			concurrentlyUpdated: 0,
			failures: [],
		});
	});
});
