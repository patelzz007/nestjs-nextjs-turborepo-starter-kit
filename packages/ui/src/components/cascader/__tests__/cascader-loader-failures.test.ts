// The cascader loader's failure and staleness paths, driven directly. A level, a search or a value resolution that
// rejects with something that is not an Error is reported as one (the original kept as its cause); a search answer
// that a newer search superseded is dropped; a resolution that finds nothing changes nothing, one that finds a chain
// remembers it, and one that fails is reported once.
import { describe, expect, it, vi } from "vitest";

import { CascaderLoaderClient } from "../cascader-async";
import { buildCascaderIndex } from "../cascader-lib";
import type { CascaderLoadResult, CascaderNode } from "../cascader-types";

type Item = CascaderNode;

const ROOTS: readonly Item[] = [{ value: "fruit", label: "Fruit", hasChildren: true }];

interface ClientSetup {
	readonly getChildren?: (node: Item | null, context: { readonly cursor?: string | undefined }) => Promise<readonly Item[] | CascaderLoadResult>;
	readonly onSearch?: (query: string) => Promise<readonly Item[]>;
	readonly resolveValue?: (value: string) => Promise<readonly Item[]>;
	readonly onLoadError?: (error: Error) => void;
}

function clientWith({ getChildren, onSearch, resolveValue, onLoadError }: ClientSetup): CascaderLoaderClient {
	const client = new CascaderLoaderClient();
	client.setOptions({
		base: buildCascaderIndex(ROOTS),
		getChildren,
		onSearch,
		resolveValue,
		onLoadError,
		onLevelSettled: undefined,
		prefetch: false,
		path: [],
		query: "",
	});
	return client;
}

/** Lets the client's promise chains run to the end. */
async function flush(): Promise<void> {
	for (let turn = 0; turn < 6; turn += 1) {
		await Promise.resolve();
	}
}

function rejectWith(reason: string): Promise<readonly Item[]> {
	return Promise.reject(new Error(reason));
}

describe("CascaderLoaderClient failures", () => {
	it("reports a level, a search and a resolution that reject with a non-Error as Errors carrying the cause", async (): Promise<void> => {
		const onLoadError = vi.fn<(error: Error) => void>();
		// A loader built on a library that rejects with a plain value rather than an Error: the case under test.
		const failWith = (cause: string): Promise<readonly Item[]> =>
			new Promise<readonly Item[]>((_resolve, reject): void => {
				Promise.resolve(cause).then(reject, reject);
			});
		const client = clientWith({
			getChildren: (): Promise<readonly Item[]> => failWith("level"),
			onSearch: (): Promise<readonly Item[]> => failWith("search"),
			resolveValue: (): Promise<readonly Item[]> => failWith("resolve"),
			onLoadError,
		});

		client.ensureLevel("fruit", "level");
		client.runSearch("app");
		client.resolveValues(["apple"]);
		await flush();

		expect(onLoadError).toHaveBeenCalledTimes(3);
		expect(onLoadError.mock.calls).toEqual(
			expect.arrayContaining([
				[expect.objectContaining({ cause: "level" }), { parent: "fruit", reason: "level" }],
				[expect.objectContaining({ cause: "search" }), { parent: null, reason: "search" }],
				[expect.objectContaining({ cause: "resolve" }), { parent: null, reason: "resolve" }],
			]),
		);
		for (const [error] of onLoadError.mock.calls) {
			expect(error).toBeInstanceOf(Error);
		}
		expect(client.getSnapshot().store.states.get("fruit")?.error).toBe(true);
		expect(client.getSnapshot().search?.error).toBe(true);
		client.dispose();
	});

	it("drops a search answer a newer search superseded", async (): Promise<void> => {
		let releaseFirst: (items: readonly Item[]) => void = (): void => undefined;
		const onSearch = vi.fn((query: string): Promise<readonly Item[]> => {
			if (query === "first") {
				return new Promise<readonly Item[]>((resolve): void => {
					releaseFirst = resolve;
				});
			}
			return Promise.resolve([{ value: "second-hit", label: "Second hit" }]);
		});
		const client = clientWith({ onSearch });

		client.runSearch("first");
		await flush();
		client.runSearch("second");
		await flush();
		releaseFirst([{ value: "first-hit", label: "First hit" }]);
		await flush();

		expect(client.getSnapshot().search?.results.map((item: Item): string => item.value)).toEqual(["second-hit"]);
		client.dispose();
	});

	it("pages a level once per position, and lets a retry re-fire a failed page", async (): Promise<void> => {
		let failMore = true;
		const getChildren = vi.fn((_node: Item | null, context?: { readonly cursor?: string | undefined }): Promise<readonly Item[] | CascaderLoadResult> => {
			if (context?.cursor === undefined) {
				return Promise.resolve({ items: [{ value: "apple", label: "Apple" }], nextCursor: "2" });
			}
			if (failMore) {
				failMore = false;
				return Promise.reject(new Error("page down"));
			}
			return Promise.resolve({ items: [{ value: "pear", label: "Pear" }] });
		});
		const client = clientWith({ getChildren });
		client.ensureLevel("fruit", "level");
		await flush();

		client.loadMore("fruit");
		client.loadMore("fruit");
		await flush();
		expect(getChildren).toHaveBeenCalledTimes(2);
		expect(client.getSnapshot().store.states.get("fruit")?.error).toBe(true);

		client.retryLevel("fruit");
		await flush();
		expect(getChildren).toHaveBeenCalledTimes(3);
		expect(
			client
				.getSnapshot()
				.store.pages.get("fruit")
				?.map((item: Item): string => item.value),
		).toEqual(["apple", "pear"]);
		// Nothing left to page, and nothing failed to retry.
		client.loadMore("fruit");
		client.retryLevel("fruit");
		await flush();
		expect(getChildren).toHaveBeenCalledTimes(3);
		client.dispose();
	});

	it("drops the answer of a level invalidated while it loaded, and of a search after dispose", async (): Promise<void> => {
		let release: (items: readonly Item[]) => void = (): void => undefined;
		const getChildren = vi.fn(
			(): Promise<readonly Item[]> =>
				new Promise<readonly Item[]>((resolve): void => {
					release = resolve;
				}),
		);
		let failSearch: (reason: Error) => void = (): void => undefined;
		const onSearch = vi.fn(
			(): Promise<readonly Item[]> =>
				new Promise<readonly Item[]>((_resolve, reject): void => {
					failSearch = reject;
				}),
		);
		const onLoadError = vi.fn<(error: Error) => void>();
		const client = clientWith({ getChildren, onSearch, onLoadError });

		client.ensureLevel("fruit", "level");
		await flush();
		client.invalidateLevel("fruit");
		release([{ value: "late", label: "Late" }]);
		await flush();
		expect(client.getSnapshot().store.pages.has("fruit")).toBe(false);

		client.runSearch("app");
		await flush();
		client.dispose();
		failSearch(new Error("too late"));
		await flush();
		expect(onLoadError).not.toHaveBeenCalled();
	});

	it("changes nothing for an empty resolution, remembers a found chain, and reports a failed one", async (): Promise<void> => {
		const onLoadError = vi.fn<(error: Error) => void>();
		const resolveValue = vi.fn((value: string): Promise<readonly Item[]> => {
			if (value === "nowhere") {
				return Promise.resolve([]);
			}
			if (value === "broken") {
				return rejectWith("resolver down");
			}
			return Promise.resolve([
				{ value: "fruit", label: "Fruit", children: [{ value: "apple", label: "Apple" }] },
				{ value: "apple", label: "Apple" },
			]);
		});
		const client = clientWith({ resolveValue, onLoadError });
		const before = client.getSnapshot().store;

		client.resolveValues(["nowhere"]);
		await flush();
		expect(client.getSnapshot().store).toBe(before);

		client.resolveValues(["apple"]);
		await flush();
		expect(client.getSnapshot().store).not.toBe(before);

		client.resolveValues(["broken"]);
		await flush();
		expect(onLoadError).toHaveBeenCalledTimes(1);
		client.dispose();
	});
});
