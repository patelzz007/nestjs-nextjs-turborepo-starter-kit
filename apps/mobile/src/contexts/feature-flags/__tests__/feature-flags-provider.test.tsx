import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react-native";
import { epochMs, type Exposure, type FeatureFlagBundle } from "@workspace/shared";
import * as React from "react";
import { Text } from "react-native";

import { createTestQueryClient } from "../../../../test/query-clients";
import type { ServerEvent } from "../../../lib/server-events";
import { FeatureFlagGate, FeatureFlagsProvider, StaticFeatureFlagsProvider, useFeatureFlag } from "../feature-flags-provider";

const GATED = "Gated content";

const mockBundle: FeatureFlagBundle = {
	version: 1,
	app: "mobile",
	evaluatedAt: epochMs(1_800_000_000_000),
	nextChangeAt: null,
	flags: [{ key: "mobile-analytics", on: true, source: "DEFAULT", revision: null, ruleId: null }],
	configs: [],
};

interface Boundaries {
	/** The session's root route ("app" while signed in). */
	route: string;
	/** Whether the app is in the foreground. */
	active: boolean;
	/** Every exposure the API received. */
	sent: Exposure[];
}
const mockBoundaries: Boundaries = { route: "app", active: true, sent: [] };

/** The bundle the API answers with; a test may schedule its next change. */
const mockAnswer: { bundle: FeatureFlagBundle } = { bundle: mockBundle };

/** The part of the API client the provider uses. */
interface MockFlagsApi {
	readonly featureFlags: {
		readonly bundle: { readonly useQuery: () => { readonly data: { readonly data: FeatureFlagBundle } } };
		readonly exposures: { readonly mutate: (input: { readonly exposures: readonly Exposure[] }) => Promise<void> };
	};
}

jest.mock("../../../lib/api-context", () => ({
	useApi: (): MockFlagsApi => ({
		featureFlags: {
			bundle: { useQuery: (): { readonly data: { readonly data: FeatureFlagBundle } } => ({ data: { data: mockAnswer.bundle } }) },
			exposures: {
				mutate: (input: { readonly exposures: readonly Exposure[] }): Promise<void> => {
					mockBoundaries.sent.push(...input.exposures);
					return Promise.resolve();
				},
			},
		},
	}),
}));
jest.mock("../../../features/session/facade", () => ({ useRootRoute: (): string => mockBoundaries.route }));
jest.mock("../../../lib/use-app-active", () => ({ useAppActive: (): boolean => mockBoundaries.active }));
jest.mock("../../../features/language/use-app-language", () => ({ useAppLanguage: (): string => "en" }));
jest.mock("../../../runtime/runtime-context", () => ({ useReadyRuntime: (): object => ({}) }));
/** What the provider handed the version stream, so a test can send it frames. */
const mockStream: { onEvent: (event: ServerEvent) => void; onState: () => void } = { onEvent: (): void => undefined, onState: (): void => undefined };
jest.mock("../../../lib/api-event-stream", () => ({
	openApiEventStream: (options: { readonly onEvent: (event: ServerEvent) => void; readonly onState: () => void }): { close: () => void } => {
		mockStream.onEvent = options.onEvent;
		mockStream.onState = options.onState;
		return { close: (): void => undefined };
	},
}));

const STORAGE = { read: (): Promise<string | null> => Promise.resolve(null), write: (): Promise<void> => Promise.resolve() };

/** A screen that reads a flag as it first renders, as every flag-gated screen does. */
function Screen(): null {
	useFeatureFlag("mobile-analytics");
	return null;
}

function App(): React.JSX.Element {
	const [queryClient] = React.useState(createTestQueryClient);
	return (
		<QueryClientProvider client={queryClient}>
			<FeatureFlagsProvider storage={STORAGE}>
				<Screen />
			</FeatureFlagsProvider>
		</QueryClientProvider>
	);
}

describe("FeatureFlagsProvider (mobile)", () => {
	beforeEach(() => {
		mockBoundaries.route = "app";
		mockBoundaries.active = true;
		mockBoundaries.sent = [];
		mockAnswer.bundle = mockBundle;
	});

	afterEach(() => {
		jest.useRealTimers();
		jest.restoreAllMocks();
	});

	it("reads the bundle again on a version frame or a resync, and on nothing else", async () => {
		const invalidate = jest.spyOn(QueryClient.prototype, "invalidateQueries");
		await render(<App />);
		const before = invalidate.mock.calls.length;

		await act(async () => {
			mockStream.onState();
			mockStream.onEvent({ type: "heartbeat", data: "" });
			await Promise.resolve();
		});
		expect(invalidate.mock.calls).toHaveLength(before);
		await act(async () => {
			mockStream.onEvent({ type: "message", data: "2" });
			mockStream.onEvent({ type: "resync", data: "" });
			await Promise.resolve();
		});

		expect(invalidate.mock.calls).toHaveLength(before + 2);
	});

	it("reads the bundle again when a scheduled rollout takes its next step", async () => {
		jest.useFakeTimers();
		mockAnswer.bundle = { ...mockBundle, nextChangeAt: epochMs(Date.now() + 60_000) };
		const invalidate = jest.spyOn(QueryClient.prototype, "invalidateQueries");
		await render(<App />);
		const before = invalidate.mock.calls.length;

		await act(async () => {
			jest.advanceTimersByTime(60_000);
			await Promise.resolve();
		});

		expect(invalidate.mock.calls.length).toBeGreaterThan(before);
	});

	it("shows nothing for a flag that is off, unless told what to show instead", async () => {
		const view = await render(
			<StaticFeatureFlagsProvider bundle={mockBundle}>
				<FeatureFlagGate flag="showcase">
					<Text>{GATED}</Text>
				</FeatureFlagGate>
			</StaticFeatureFlagsProvider>,
		);
		expect(view.queryByText(GATED)).toBeNull();

		await view.rerender(
			<StaticFeatureFlagsProvider bundle={mockBundle}>
				<FeatureFlagGate flag="mobile-analytics">
					<Text>{GATED}</Text>
				</FeatureFlagGate>
			</StaticFeatureFlagsProvider>,
		);
		expect(view.getByText(GATED)).toBeOnTheScreen();
	});

	it("refuses a flag read outside the provider", async () => {
		jest.spyOn(console, "error").mockImplementation((): void => undefined);

		await expect(render(<Screen />)).rejects.toThrow("Feature flags are read inside FeatureFlagsProvider");
	});

	it("sends the first screen's exposure when the app goes to the background", async () => {
		const view = await render(<App />);

		mockBoundaries.active = false;
		await act(async () => {
			await view.rerender(<App />);
		});

		expect(mockBoundaries.sent).toEqual([expect.objectContaining({ kind: "FLAG", key: "mobile-analytics", on: true })]);
	});

	it("drops what was seen when the person signs out, before it is sent", async () => {
		const view = await render(<App />);

		mockBoundaries.route = "auth";
		await act(async () => {
			await view.rerender(<App />);
		});
		mockBoundaries.active = false;
		await act(async () => {
			await view.rerender(<App />);
		});

		expect(mockBoundaries.sent).toEqual([]);
	});
});
