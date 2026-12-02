// @vitest-environment jsdom
// The live feature flag provider: which bundle it hands the screens (the fetched one, else the server's), the
// scheduled refetch, the live stream while signed in, and the exposures it sends when the page leaves.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { epochMs, type Envelope, type Exposure, type FeatureFlagBundle } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { envelopeFixture } from "../../../../testing/auth-fixtures";
import { FeatureFlagsContext } from "../feature-flags-context";
import { FeatureFlagsProvider } from "../feature-flags-provider";

type SendExposures = (input: { readonly exposures: readonly Exposure[] }) => Promise<void>;

interface ProviderMocks {
	bundle: Envelope<FeatureFlagBundle> | undefined;
	isAuthenticated: boolean;
	readonly sendExposures: Mock<SendExposures>;
	readonly liveUrls: string[];
}

const mocks = vi.hoisted((): ProviderMocks => ({ bundle: undefined, isAuthenticated: false, sendExposures: vi.fn<SendExposures>(), liveUrls: [] }));

vi.mock("../../../features/auth/facade", () => ({
	useAuth: (): object => ({
		isAuthenticated: mocks.isAuthenticated,
		user: mocks.isAuthenticated ? { id: "user-1" } : null,
		api: { featureFlags: { bundle: { useQuery: (): object => ({ data: mocks.bundle }) }, exposures: { mutate: mocks.sendExposures } } },
	}),
	useAuthClientType: (): "web" => "web",
}));

vi.mock("../../../features/live-updates/live-query-invalidation", () => ({
	liveEventsUrl: (path: string, clientType: string): string => `${path}?client=${clientType}`,
	useLiveQueryInvalidation: ({ url }: { readonly url: string }): void => {
		mocks.liveUrls.push(url);
	},
}));

const NOW = 1_786_428_000_000;

function bundle(version: number, nextChangeAt: number | null = null): FeatureFlagBundle {
	return { version, app: "web", evaluatedAt: epochMs(NOW), nextChangeAt: nextChangeAt === null ? null : epochMs(nextChangeAt), flags: [], configs: [] };
}

const EXPOSURE: Exposure = {
	kind: "FLAG",
	key: "web-activity",
	on: true,
	source: "DEFAULT",
	revision: 1,
	ruleId: null,
	at: epochMs(NOW),
};

/** Shows the bundle's version and notes one exposure, as a flagged screen would. */
function Probe(): React.JSX.Element {
	const context = React.useContext(FeatureFlagsContext);
	React.useEffect((): void => {
		context?.note(EXPOSURE);
	}, [context]);
	return <p>{`version ${String(context?.bundle?.version ?? "none")}`}</p>;
}

let queryClient: QueryClient;

function renderProvider(initialBundle?: FeatureFlagBundle | null): ReturnType<typeof render> {
	return render(
		<QueryClientProvider client={queryClient}>
			<FeatureFlagsProvider app="web" initialBundle={initialBundle}>
				<Probe />
			</FeatureFlagsProvider>
		</QueryClientProvider>,
	);
}

beforeEach((): void => {
	queryClient = new QueryClient();
	mocks.bundle = undefined;
	mocks.isAuthenticated = false;
	mocks.liveUrls.length = 0;
	mocks.sendExposures.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.clearAllMocks();
});

describe("FeatureFlagsProvider", () => {
	it("hands out the server's bundle until the browser fetched its own, and none before either", () => {
		const { rerender, unmount } = renderProvider(bundle(3));
		expect(screen.getByText("version 3")).toBeTruthy();

		mocks.bundle = envelopeFixture(bundle(4));
		rerender(
			<QueryClientProvider client={queryClient}>
				<FeatureFlagsProvider app="web" initialBundle={bundle(3)}>
					<Probe />
				</FeatureFlagsProvider>
			</QueryClientProvider>,
		);
		expect(screen.getByText("version 4")).toBeTruthy();
		unmount();

		mocks.bundle = undefined;
		renderProvider();
		expect(screen.getByText("version none")).toBeTruthy();
	});

	it("follows the live stream only while signed in", () => {
		renderProvider(bundle(1));
		expect(mocks.liveUrls).toEqual([]);
		cleanup();

		mocks.isAuthenticated = true;
		renderProvider(bundle(1));
		expect(mocks.liveUrls.at(0)).toMatch(/\?client=web$/u);
	});

	it("refetches the bundle when a scheduled rollout next changes", () => {
		vi.useFakeTimers({ now: NOW });
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");
		renderProvider(bundle(1, NOW + 60_000));

		act((): void => {
			vi.advanceTimersByTime(59_999);
		});
		expect(invalidate).not.toHaveBeenCalled();
		act((): void => {
			vi.advanceTimersByTime(1);
		});
		expect(invalidate).toHaveBeenCalledWith({ queryKey: ["feature-flags", "bundle"] });
	});

	it("forgets what was seen when another person signs in", async () => {
		const tree = (): React.JSX.Element => (
			<QueryClientProvider client={queryClient}>
				<FeatureFlagsProvider app="web" initialBundle={bundle(1)}>
					<Probe />
				</FeatureFlagsProvider>
			</QueryClientProvider>
		);
		const { rerender, unmount } = render(tree());

		mocks.isAuthenticated = true;
		rerender(tree());
		unmount();
		await act(async (): Promise<void> => {
			await Promise.resolve();
		});

		expect(mocks.sendExposures).not.toHaveBeenCalled();
	});

	// Regression: the provider reset its queue on mount, after the screens' effects had noted the first view.
	it("sends what the page showed when it leaves", async () => {
		const { unmount } = renderProvider(bundle(1));

		unmount();

		await vi.waitFor((): void => {
			expect(mocks.sendExposures).toHaveBeenCalledWith(expect.objectContaining({ app: "web", exposures: [EXPOSURE] }));
		});
	});
});
