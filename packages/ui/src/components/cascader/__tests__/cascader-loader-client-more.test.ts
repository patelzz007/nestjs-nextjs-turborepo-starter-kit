// The loader client's remaining paths. A client with no options, or no loader, asks for nothing. A failed "more"
// page is not re-asked with the same count (its retry is), and a page that says there is more without a cursor
// pages on with none. A root that fails reports no parent. A response that lands after its level was invalidated
// is dropped silently. Invalidating the root by `null` works, and a resolve that finds no chain records nothing.
import { afterEach, describe, expect, it, vi } from "vitest";

import { CascaderLoaderClient, type CascaderChildrenResult } from "../cascader-async";
import { buildCascaderIndex, CASCADER_ROOT_KEY } from "../cascader-lib";
import type { CascaderLoadContext, CascaderNode } from "../cascader-types";

type Loader = (node: CascaderNode | null, context: CascaderLoadContext) => CascaderChildrenResult | Promise<CascaderChildrenResult>;
type Resolver = (value: string) => readonly CascaderNode[] | Promise<readonly CascaderNode[]>;

const APPLE: CascaderNode = { value: "apple", label: "Apple" };

const onLoadError = vi.fn<(error: Error, context: { readonly parent: string | null; readonly reason: string }) => void>();

function clientWith(getChildren: Loader | undefined, resolveValue?: Resolver): CascaderLoaderClient {
	const client = new CascaderLoaderClient();
	client.setOptions({
		base: buildCascaderIndex([]),
		getChildren,
		onSearch: undefined,
		resolveValue,
		onLoadError,
		onLevelSettled: undefined,
		prefetch: false,
		path: [],
		query: "",
	});
	return client;
}

async function flush(): Promise<void> {
	await new Promise<void>((resolve): void => {
		setTimeout(resolve, 0);
	});
}

afterEach((): void => {
	onLoadError.mockReset();
});

describe("CascaderLoaderClient without a loader", (): void => {
	it("asks for nothing before it has options, or when the options carry no loader", async (): Promise<void> => {
		const bare = new CascaderLoaderClient();
		bare.ensureLevel(CASCADER_ROOT_KEY, "level");
		bare.loadMore(CASCADER_ROOT_KEY);
		bare.retryLevel(CASCADER_ROOT_KEY);
		bare.runSearch("app");
		bare.retrySearch();
		bare.resolveValues(["apple"]);
		await flush();
		expect(bare.getSnapshot().store.states.size).toBe(0);
		expect(bare.getSnapshot().search).toBeNull();

		const unloaded = clientWith(undefined);
		unloaded.ensureLevel(CASCADER_ROOT_KEY, "level");
		await flush();
		expect(unloaded.getSnapshot().store.states.size).toBe(0);
	});
});

describe("CascaderLoaderClient paging", (): void => {
	it("pages on without a cursor, does not re-ask a failed page with the same count, and retries it", async (): Promise<void> => {
		let failNext = false;
		const getChildren = vi.fn<Loader>((): CascaderChildrenResult => {
			if (failNext) {
				throw new Error("offline");
			}
			return { items: [APPLE], hasMore: true };
		});
		const client = clientWith(getChildren);
		client.ensureLevel(CASCADER_ROOT_KEY, "level");
		await flush();

		failNext = true;
		client.loadMore(CASCADER_ROOT_KEY);
		await flush();
		expect(getChildren).toHaveBeenCalledTimes(2);
		expect(onLoadError).toHaveBeenLastCalledWith(expect.any(Error), { parent: null, reason: "more" });

		client.loadMore(CASCADER_ROOT_KEY);
		await flush();
		expect(getChildren).toHaveBeenCalledTimes(2);

		failNext = false;
		client.retryLevel(CASCADER_ROOT_KEY);
		await flush();
		expect(getChildren).toHaveBeenCalledTimes(3);
	});
});

describe("CascaderLoaderClient closing the panel", (): void => {
	it("stops a running search without touching level states, and a running level without a search", async (): Promise<void> => {
		const never = (): Promise<CascaderChildrenResult> => new Promise<CascaderChildrenResult>((): void => undefined);
		const searching = new CascaderLoaderClient();
		searching.setOptions({
			base: buildCascaderIndex([]),
			getChildren: undefined,
			onSearch: never,
			resolveValue: undefined,
			onLoadError,
			onLevelSettled: undefined,
			prefetch: false,
			path: [],
			query: "app",
		});
		searching.runSearch("app");
		const statesBefore = searching.getSnapshot().store.states;
		searching.cancelPanel();
		expect(searching.getSnapshot().store.states).toBe(statesBefore);
		expect(searching.getSnapshot().search?.loading).toBe(false);

		const loading = clientWith(never);
		loading.ensureLevel(CASCADER_ROOT_KEY, "level");
		await flush();
		loading.cancelPanel();
		expect(loading.getSnapshot().store.states.has(CASCADER_ROOT_KEY)).toBe(false);
		expect(loading.getSnapshot().search).toBeNull();
	});
});

describe("CascaderLoaderClient invalidation", (): void => {
	it("drops a failure that lands after its level was invalidated, and invalidates the root by null", async (): Promise<void> => {
		let reject: (error: Error) => void = (): void => undefined;
		const getChildren = vi.fn<Loader>(
			(): Promise<CascaderChildrenResult> =>
				new Promise<CascaderChildrenResult>((_resolve, rejectLoad): void => {
					reject = rejectLoad;
				}),
		);
		const client = clientWith(getChildren);
		client.ensureLevel(CASCADER_ROOT_KEY, "level");
		await flush();

		client.invalidateLevel(null);
		reject(new Error("late"));
		await flush();

		expect(onLoadError).not.toHaveBeenCalled();
		expect(client.getSnapshot().store.states.has(CASCADER_ROOT_KEY)).toBe(false);
	});

	it("records nothing for a resolve that finds no chain", async (): Promise<void> => {
		const client = clientWith(undefined, (): readonly CascaderNode[] => []);
		const before = client.getSnapshot().store;

		client.resolveValues(["ghost"]);
		await flush();

		expect(client.getSnapshot().store).toBe(before);
	});
});
