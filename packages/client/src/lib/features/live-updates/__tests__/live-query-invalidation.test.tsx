// @vitest-environment jsdom
// The hook wires the stream to the browser: a real EventSource (faked here) and the window's timers for the
// reconnect backoff. The stream's own rules have their own suite.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RefreshResult } from "../../../api/api-request";
import { DEFAULT_RECONNECT_BACKOFF } from "../reconnecting-event-stream";

vi.mock("../../../contexts/identity", () => ({
	useAuthCommands: (): { readonly refreshSession: () => Promise<RefreshResult> } => ({ refreshSession: (): Promise<RefreshResult> => Promise.resolve("ok") }),
}));

const { useLiveQueryInvalidation } = await import("../live-query-invalidation");

/** `EventSource.readyState` of a connection closed for good. */
const CLOSED = 2;
const QUERY_KEY = ["live"];

class FakeEventSource {
	public static readonly opened: FakeEventSource[] = [];
	public readyState = CLOSED;
	private readonly _listeners = new Map<string, () => void>();

	public constructor(public readonly url: string) {
		FakeEventSource.opened.push(this);
	}

	public addEventListener(type: string, listener: () => void): void {
		this._listeners.set(type, listener);
	}

	public removeEventListener(type: string): void {
		this._listeners.delete(type);
	}

	public close(): void {
		this.readyState = CLOSED;
	}

	public fail(): void {
		this._listeners.get("error")?.();
	}
}

/** Fails the most recently opened connection. */
function failLatest(): void {
	const [latest] = [...FakeEventSource.opened].reverse();
	latest?.fail();
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	FakeEventSource.opened.length = 0;
});

describe("useLiveQueryInvalidation", () => {
	it("reconnects on the window's timer after a terminal close, and cancels a pending reconnect on unmount", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("EventSource", FakeEventSource);
		const client = new QueryClient();
		const wrapper = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
		const { unmount } = renderHook(() => useLiveQueryInvalidation({ url: "/events", queryKey: QUERY_KEY }), { wrapper });

		await act(async () => {
			failLatest();
			await vi.advanceTimersByTimeAsync(DEFAULT_RECONNECT_BACKOFF.initialDelayMs);
		});
		expect(FakeEventSource.opened).toHaveLength(2);

		await act(async () => {
			failLatest();
			await Promise.resolve();
		});
		const clearTimeout = vi.spyOn(window, "clearTimeout");
		unmount();
		expect(clearTimeout).toHaveBeenCalled();
	});
});
