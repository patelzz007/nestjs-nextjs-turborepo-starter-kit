// The cascader's request machinery on its quieter paths. A page that repeats a value keeps the first. A search that
// returns the very same nodes again changes no detached entry. A root with no static items is asked for with no
// parent node. A resolve still running when the load key changes neither counts as failed nor reports. Invalidating
// a level never asked for changes nothing.
import { afterEach, describe, expect, it, vi } from "vitest";

import { CascaderLoaderClient, type CascaderChildrenResult } from "../cascader-async";
import { buildCascaderIndex, CASCADER_ROOT_KEY } from "../cascader-lib";
import type { CascaderLoadContext, CascaderNode } from "../cascader-types";

type Loader = (node: CascaderNode | null, context: CascaderLoadContext) => CascaderChildrenResult | Promise<CascaderChildrenResult>;
type Searcher = (query: string) => CascaderChildrenResult | Promise<CascaderChildrenResult>;
type Resolver = (value: string) => readonly CascaderNode[] | Promise<readonly CascaderNode[]>;

const APPLE: CascaderNode = { value: "apple", label: "Apple" };
const APPLE_AGAIN: CascaderNode = { value: "apple", label: "Apple (again)" };

interface ClientSetup {
	readonly roots?: readonly CascaderNode[];
	readonly getChildren?: Loader;
	readonly onSearch?: Searcher;
	readonly resolveValue?: Resolver;
}

const onLoadError = vi.fn<(error: Error) => void>();

function clientWith(setup: ClientSetup): CascaderLoaderClient {
	const client = new CascaderLoaderClient();
	client.setOptions({
		base: buildCascaderIndex(setup.roots ?? []),
		getChildren: setup.getChildren,
		onSearch: setup.onSearch,
		resolveValue: setup.resolveValue,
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

describe("CascaderLoaderClient pages and searches", (): void => {
	it("keeps the first of a value a page repeats, and asks for a root with no parent node", async (): Promise<void> => {
		const getChildren = vi.fn<Loader>((): readonly CascaderNode[] => [APPLE, APPLE_AGAIN]);
		const client = clientWith({ getChildren });
		client.ensureLevel(CASCADER_ROOT_KEY, "level");
		await flush();

		expect(getChildren.mock.lastCall?.at(0)).toBeNull();
		expect(client.getSnapshot().store.pages.get(CASCADER_ROOT_KEY)).toEqual([APPLE]);
	});

	it("leaves the detached nodes alone when a search returns the same nodes again", async (): Promise<void> => {
		const client = clientWith({ onSearch: (): readonly CascaderNode[] => [APPLE] });
		client.runSearch("app");
		await flush();
		const detached = client.getSnapshot().store.detached;

		client.runSearch("appl");
		await flush();
		expect(client.getSnapshot().store.detached).toBe(detached);
		expect(client.getSnapshot().search?.results).toEqual([APPLE]);
	});
});

describe("CascaderLoaderClient resets", (): void => {
	it("neither fails nor reports a resolve the load key replaced", async (): Promise<void> => {
		let fail: (error: Error) => void = (): void => undefined;
		const resolveValue = vi.fn<Resolver>(
			(): Promise<readonly CascaderNode[]> =>
				new Promise<readonly CascaderNode[]>((_resolve, reject): void => {
					fail = reject;
				}),
		);
		const client = clientWith({ resolveValue });
		client.syncLoadKey("first");
		client.resolveValues(["apple"]);
		await flush();
		client.syncLoadKey("second");
		fail(new Error("too late"));
		await flush();
		expect(onLoadError).not.toHaveBeenCalled();

		// Not marked failed: the reopen has nothing to un-ask, and the value was forgotten by the reset anyway.
		client.reopen();
		client.resolveValues(["apple"]);
		await flush();
		expect(resolveValue).toHaveBeenCalledTimes(2);
	});

	it("changes nothing when a level never asked for is invalidated", (): void => {
		const client = clientWith({ getChildren: (): readonly CascaderNode[] => [] });
		const listener = vi.fn<() => void>();
		client.subscribe(listener);
		const before = client.getSnapshot();
		client.invalidateLevel("never");
		expect(client.getSnapshot()).toBe(before);
		expect(listener).not.toHaveBeenCalled();
	});
});
