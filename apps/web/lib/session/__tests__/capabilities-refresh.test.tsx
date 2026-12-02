// @vitest-environment jsdom
// A capability refusal re-reads the session's capabilities, for a signed-in session only (a guest has none to re-read).
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

interface Probes {
	refresh: (() => void) | undefined;
	readonly refetch: ReturnType<typeof vi.fn<() => Promise<void>>>;
}

const probes = vi.hoisted((): Probes => ({ refresh: undefined, refetch: vi.fn<() => Promise<void>>() }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: { auth: { permissions: { useQuery: (): object => ({ data: undefined, isError: false, refetch: probes.refetch }) } } },
	}),
	useIsServerRenderedSession: (): boolean => true,
}));
vi.mock("@workspace/client/lib/contexts/authorization/capability-refusals", () => ({
	useRefreshOnCapabilityRefusal: (refresh: () => void): void => {
		probes.refresh = refresh;
	},
}));

const { useSessionPermissionsQuery } = await import("@/lib/session/capabilities");

afterEach(() => {
	cleanup();
	probes.refetch.mockReset();
});

describe("useSessionPermissionsQuery, after a capability refusal", () => {
	it("re-reads a signed-in session's capabilities, and leaves a guest's alone", () => {
		probes.refetch.mockResolvedValue(undefined);
		renderHook(() => useSessionPermissionsQuery(undefined, true));
		probes.refresh?.();
		expect(probes.refetch).toHaveBeenCalledTimes(1);

		cleanup();
		renderHook(() => useSessionPermissionsQuery(undefined, false));
		probes.refresh?.();
		expect(probes.refetch).toHaveBeenCalledTimes(1);
	});
});
