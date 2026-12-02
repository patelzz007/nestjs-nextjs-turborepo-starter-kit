// The cascader's request machinery, driven directly: it pages a level through its cursor (and asks for each page
// once), reports and retries a failed level, keeps only the latest search, drops everything on a new load key,
// prefetches a highlighted branch after a pause, re-asks a failed resolve once the picker reopens, and on close
// leaves no level stuck loading.
import { afterEach, describe, expect, it, vi } from "vitest";

import { CASCADER_PREFETCH_DELAY_MS, CascaderLoaderClient, type CascaderChildrenResult } from "../cascader-async";
import { buildCascaderIndex, CASCADER_ROOT_KEY } from "../cascader-lib";
import type { CascaderLoadContext, CascaderNode } from "../cascader-types";

type Loader = (node: CascaderNode | null, context: CascaderLoadContext) => CascaderChildrenResult | Promise<CascaderChildrenResult>;
type Searcher = (query: string) => CascaderChildrenResult | Promise<CascaderChildrenResult>;
type Resolver = (value: string) => readonly CascaderNode[] | Promise<readonly CascaderNode[]>;

const ROOTS: readonly CascaderNode[] = [{ value: "fruit", label: "Fruit", hasChildren: true }];
const APPLE: CascaderNode = { value: "apple", label: "Apple" };
const PEAR: CascaderNode = { value: "pear", label: "Pear" };

interface ClientSetup {
	readonly getChildren?: Loader;
	readonly onSearch?: Searcher;
	readonly resolveValue?: Resolver;
	readonly prefetch?: boolean;
	readonly query?: string;
}

const onLoadError = vi.fn<(error: Error, context: { readonly reason: string }) => void>();

function clientWith(setup: ClientSetup): CascaderLoaderClient {
	const client = new CascaderLoaderClient();
	client.setOptions({
		base: buildCascaderIndex(ROOTS),
		getChildren: setup.getChildren,
		onSearch:
			setup.onSearch === undefined
				? undefined
				: (query: string): CascaderChildrenResult | Promise<CascaderChildrenResult> => (setup.onSearch ?? ((): readonly CascaderNode[] => []))(query),
		resolveValue:
			setup.resolveValue === undefined
				? undefined
				: (value: string): readonly CascaderNode[] | Promise<readonly CascaderNode[]> => (setup.resolveValue ?? ((): readonly CascaderNode[] => []))(value),
		onLoadError,
		onLevelSettled: undefined,
		prefetch: setup.prefetch ?? false,
		path: [],
		query: setup.query ?? "",
	});
	return client;
}

/** A promise the test settles by hand. */
function deferred<T>(): { readonly promise: Promise<T>; readonly resolve: (value: T) => void; readonly reject: (error: Error) => void } {
	let resolve: (value: T) => void = (): void => undefined;
	let reject: (error: Error) => void = (): void => undefined;
	const promise = new Promise<T>((settleResolve, settleReject): void => {
		resolve = settleResolve;
		reject = settleReject;
	});
	return { promise, resolve, reject };
}

afterEach((): void => {
	vi.useRealTimers();
	onLoadError.mockReset();
});

describe("CascaderLoaderClient without loaders", (): void => {
	it("asks for nothing it has no loader for", (): void => {
		const client = clientWith({});
		const listener = vi.fn<() => void>();
		const unsubscribe = client.subscribe(listener);

		client.ensureLevel("fruit", "level");
		client.loadMore("fruit");
		client.retryLevel("fruit");
		client.runSearch("app");
		client.retrySearch();
		client.resolveValues(["apple"]);
		client.prefetchNode(ROOTS.at(0) ?? null);
		client.clearSearch();
		client.cancelPanel();
		unsubscribe();

		expect(client.getSnapshot().store.states.size).toBe(0);
		expect(listener).not.toHaveBeenCalled();
	});
});

describe("CascaderLoaderClient paging", (): void => {
	it("pages a level through its cursor, once per page, and stops when there is no more", async (): Promise<void> => {
		const getChildren = vi.fn<Loader>((_node, context) => (context.cursor === undefined ? { items: [APPLE], nextCursor: "page-2" } : { items: [PEAR] }));
		const client = clientWith({ getChildren });

		client.ensureLevel("fruit", "level");
		await vi.waitFor((): void => {
			expect(client.getSnapshot().store.states.get("fruit")?.hasMore).toBe(true);
		});
		client.loadMore("fruit");
		client.loadMore("fruit");
		await vi.waitFor((): void => {
			expect(
				client
					.getSnapshot()
					.store.pages.get("fruit")
					?.map((node) => node.value),
			).toEqual(["apple", "pear"]);
		});
		client.loadMore("fruit");

		expect(getChildren).toHaveBeenCalledTimes(2);
		client.invalidateLevel("fruit");
		client.invalidateLevel("fruit");
		expect(client.getSnapshot().store.states.has("fruit")).toBe(false);
	});

	it("reports each failure of a level, and retries it until it loads", async (): Promise<void> => {
		let calls = 0;
		const getChildren = vi.fn<Loader>((): Promise<CascaderChildrenResult> => {
			calls += 1;
			if (calls === 1) {
				return Promise.reject(new Error("Network down"));
			}
			if (calls === 2) {
				return Promise.reject(new Error("Timed out"));
			}
			return Promise.resolve([APPLE]);
		});
		const client = clientWith({ getChildren });

		// The root level is the one `items` already fills; a branch below it is loaded.
		client.ensureLevel(CASCADER_ROOT_KEY, "level");
		expect(client.getSnapshot().store.states.has(CASCADER_ROOT_KEY)).toBe(false);
		client.ensureLevel("fruit", "level");
		await vi.waitFor((): void => {
			expect(client.getSnapshot().store.states.get("fruit")?.error).toBe(true);
		});
		client.retryLevel("fruit");
		await vi.waitFor((): void => {
			expect(onLoadError).toHaveBeenCalledTimes(2);
		});
		client.retryLevel("fruit");
		await vi.waitFor((): void => {
			expect(client.getSnapshot().store.states.get("fruit")?.error).toBe(false);
		});
		client.retryLevel("fruit");

		expect(onLoadError.mock.calls.map(([error]) => error.message)).toEqual(["Network down", "Timed out"]);
		expect(getChildren).toHaveBeenCalledTimes(3);
	});
});

describe("CascaderLoaderClient search", (): void => {
	it("keeps only the latest search, reports a failed one, and retries the current query", async (): Promise<void> => {
		const first = deferred<CascaderChildrenResult>();
		// Built on demand: a rejection made ahead of time would go unhandled until its turn.
		const answers: (() => Promise<CascaderChildrenResult>)[] = [
			(): Promise<CascaderChildrenResult> => first.promise,
			(): Promise<CascaderChildrenResult> => Promise.resolve([PEAR]),
			(): Promise<CascaderChildrenResult> => Promise.reject(new Error("Search down")),
			(): Promise<CascaderChildrenResult> => Promise.resolve([APPLE]),
		];
		const onSearch = vi.fn<Searcher>((): Promise<CascaderChildrenResult> => (answers.shift() ?? ((): Promise<CascaderChildrenResult> => Promise.resolve([])))());
		const client = clientWith({ onSearch, query: "  ap  " });

		client.runSearch("a");
		client.runSearch("pe");
		await vi.waitFor((): void => {
			expect(client.getSnapshot().search?.results.map((node) => node.value)).toEqual(["pear"]);
		});
		first.resolve([APPLE]);
		await Promise.resolve();
		expect(client.getSnapshot().search?.query).toBe("pe");

		client.runSearch("x");
		await vi.waitFor((): void => {
			expect(client.getSnapshot().search?.error).toBe(true);
		});
		expect(onLoadError).toHaveBeenCalledWith(expect.objectContaining({ message: "Search down" }), expect.objectContaining({ reason: "search" }));

		client.retrySearch();
		await vi.waitFor((): void => {
			expect(client.getSnapshot().search?.query).toBe("ap");
		});
		client.clearSearch();
		client.clearSearch();
		expect(client.getSnapshot().search).toBeNull();
	});

	it("does not retry a blank query", (): void => {
		const onSearch = vi.fn<Searcher>((): readonly CascaderNode[] => []);
		const client = clientWith({ onSearch, query: "   " });

		client.retrySearch();

		expect(onSearch).not.toHaveBeenCalled();
	});
});

describe("CascaderLoaderClient load key", (): void => {
	it("keeps the cache for the same key, and drops it and aborts what is in flight for a new one", async (): Promise<void> => {
		const pending = deferred<CascaderChildrenResult>();
		const client = clientWith({ getChildren: (): Promise<CascaderChildrenResult> => pending.promise });

		client.syncLoadKey("tenant-1");
		client.ensureLevel("fruit", "level");
		client.syncLoadKey("tenant-1");
		expect(client.getSnapshot().store.states.get("fruit")?.loading).toBe(true);

		client.syncLoadKey("tenant-2");
		pending.resolve([APPLE]);
		await Promise.resolve();

		expect(client.getSnapshot().store.states.size).toBe(0);
	});
});

describe("CascaderLoaderClient prefetch", (): void => {
	it("prefetches a highlighted branch after a pause, and never a leaf or a loaded branch", async (): Promise<void> => {
		vi.useFakeTimers();
		const getChildren = vi.fn<Loader>((): readonly CascaderNode[] => [APPLE]);
		const client = clientWith({ getChildren, prefetch: true });

		client.prefetchNode(null);
		client.prefetchNode(APPLE);
		client.prefetchNode(ROOTS.at(0) ?? null);
		client.prefetchNode(ROOTS.at(0) ?? null);
		await vi.advanceTimersByTimeAsync(CASCADER_PREFETCH_DELAY_MS);
		expect(getChildren).toHaveBeenCalledTimes(1);

		client.prefetchNode(ROOTS.at(0) ?? null);
		await vi.advanceTimersByTimeAsync(CASCADER_PREFETCH_DELAY_MS);
		expect(getChildren).toHaveBeenCalledTimes(1);
		client.dispose();
	});
});

describe("CascaderLoaderClient resolve", (): void => {
	it("asks once per unknown value, and again after a failure once the picker reopens", async (): Promise<void> => {
		let asked = 0;
		const resolveValue = vi.fn<Resolver>((): Promise<readonly CascaderNode[]> => {
			asked += 1;
			return asked === 1 ? Promise.reject(new Error("Not found")) : Promise.resolve([...ROOTS, APPLE]);
		});
		const client = clientWith({ resolveValue });

		client.resolveValues(["", "fruit", "apple", "apple"]);
		await vi.waitFor((): void => {
			expect(onLoadError).toHaveBeenCalledTimes(1);
		});
		client.resolveValues(["apple"]);
		expect(resolveValue).toHaveBeenCalledTimes(1);

		client.reopen();
		client.resolveValues(["apple"]);
		await vi.waitFor((): void => {
			expect(client.getSnapshot().store.detached.has("apple")).toBe(true);
		});
		expect(resolveValue).toHaveBeenCalledTimes(2);
	});
});

describe("CascaderLoaderClient closing the panel", (): void => {
	it("leaves no level stuck loading, keeps a loaded page, and stops a search's spinner", async (): Promise<void> => {
		const more = deferred<CascaderChildrenResult>();
		const fresh = deferred<CascaderChildrenResult>();
		const searching = deferred<CascaderChildrenResult>();
		const getChildren = vi.fn<Loader>((node, context): CascaderChildrenResult | Promise<CascaderChildrenResult> => {
			if (node?.value === "fruit") {
				return context.cursor === undefined ? { items: [APPLE], nextCursor: "next" } : more.promise;
			}
			return fresh.promise;
		});
		const client = clientWith({ getChildren, onSearch: (): Promise<CascaderChildrenResult> => searching.promise });

		client.ensureLevel("fruit", "level");
		await vi.waitFor((): void => {
			expect(client.getSnapshot().store.states.get("fruit")?.hasMore).toBe(true);
		});
		client.loadMore("fruit");
		client.ensureLevel("nuts", "level");
		client.runSearch("a");
		client.cancelPanel();

		const { store, search } = client.getSnapshot();
		expect(store.states.get("fruit")?.loading).toBe(false);
		expect(store.states.has("nuts")).toBe(false);
		expect(search?.loading).toBe(false);
		client.cancelPanel();
	});
});
