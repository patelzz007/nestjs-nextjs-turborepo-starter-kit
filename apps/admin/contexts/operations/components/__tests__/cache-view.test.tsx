// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { PERMISSION, type CapabilitySlug } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CacheView, formatHitRatio, formatTtl } from "@/contexts/operations/components/cache-view";

interface FlushOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

/** The flush mutation's handlers, as the page last registered them. */
interface FlushOptionsProbe {
	last: FlushOptions | undefined;
}

const { cacheQuery, flushMutate } = vi.hoisted(() => ({ cacheQuery: vi.fn(), flushMutate: vi.fn() }));
const flushOptions = vi.hoisted((): FlushOptionsProbe => ({ last: undefined }));

vi.mock("@tanstack/react-query", async (importOriginal) => ({ ...(await importOriginal<object>()), useQueryClient: (): object => ({ invalidateQueries: vi.fn() }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			operations: {
				cache: { useQuery: cacheQuery },
				flushCache: {
					useMutation: (options: FlushOptions): object => {
						flushOptions.last = options;
						return { mutate: flushMutate, isPending: false };
					},
				},
			},
		},
	}),
}));

const MB = 1_048_576;

/** The session may flush (DELETE CACHE) — the only permission the page checks. */
const GRANTED: readonly CapabilitySlug[] = [PERMISSION.CACHE.DELETE];

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return (
		<UiKitTestProviders>
			<SessionAbilityProvider capabilities={GRANTED} namespace="platform">
				{children}
			</SessionAbilityProvider>
		</UiKitTestProviders>
	);
}

beforeEach((): void => {
	cacheQuery.mockReturnValue({
		data: {
			data: {
				namespaces: [
					{
						name: "reference-data",
						version: 2,
						tier: "two-tier",
						scope: "platform",
						encrypted: false,
						ttlMs: 300_000,
						localEntries: 12,
						sharedKeys: 40,
						sharedMaxKeys: 1000,
						hits: 94,
						misses: 6,
						staleServed: 0,
						loadFailures: 1,
						refusedWrites: 0,
						hitRatio: 0.94,
					},
				],
				redis: { usedBytes: 90 * MB, maxBytes: 100 * MB, policy: "noeviction", alertPercent: 80, policyOk: true },
				circuitOpen: true,
			},
		},
	});
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("cache formatting", () => {
	it("reads ratios and TTLs the way people do", () => {
		expect(formatHitRatio(0.936)).toBe("94%");
		expect(formatHitRatio(null)).toBe("—");
		expect(formatTtl(300_000)).toBe("5 min");
		expect(formatTtl(7_200_000)).toBe("2 h");
		expect(formatTtl(45_000)).toBe("45 s");
	});
});

describe("CacheView", () => {
	it("shows each cache, Redis memory against its alert line, and an open circuit", () => {
		render(<CacheView />, { wrapper: Providers });

		expect(screen.getByText("reference-data")).toBeTruthy();
		expect(screen.getByText("94%")).toBeTruthy();
		expect(screen.getByText("No eviction")).toBeTruthy();
		expect(screen.getByText("Above the 80% alert line.")).toBeTruthy();
		expect(screen.getByText("Redis is not answering")).toBeTruthy();
	});

	it("flushes one cache with an audited reason", () => {
		render(<CacheView />, { wrapper: Providers });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Flush" }));
		});

		expect(flushMutate).toHaveBeenCalledWith(expect.objectContaining({ target: "namespace", name: "reference-data" }));
	});

	it("flushes a tenant only once its id and a reason are given", () => {
		render(<CacheView />, { wrapper: Providers });
		const button = screen.getByRole("button", { name: "Flush tenant" });
		expect(button.hasAttribute("disabled")).toBe(true);

		fireEvent.change(screen.getByLabelText("Tenant ID"), { target: { value: "0193f2c4-0000-7000-8000-0000000000c1" } });
		fireEvent.change(screen.getByLabelText("Why (at least 10 characters)"), { target: { value: "Fixed the address by hand" } });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Flush tenant" }));
		});

		expect(flushMutate).toHaveBeenCalledWith({ target: "tenant", tenantId: "0193f2c4-0000-7000-8000-0000000000c1", reason: "Fixed the address by hand" });
	});

	it("says a flush worked or why it did not", async () => {
		const success = vi.spyOn(toastMessage, "success");
		const failure = vi.spyOn(toastMessage, "error");
		render(<CacheView />, { wrapper: Providers });

		await act(async (): Promise<void> => {
			await flushOptions.last?.onSuccess();
		});
		act((): void => {
			flushOptions.last?.onError(new Error("Redis is down"));
		});

		expect(success).toHaveBeenCalledWith(expect.objectContaining({ title: "Cache flushed" }));
		expect(failure).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not flush the cache" }));
	});

	it("waits on a skeleton, and reads a Redis with no limit that evicts, encrypted caches with no shared keys, and no Redis at all", () => {
		cacheQuery.mockReturnValue({ data: undefined });
		const { container, rerender } = render(<CacheView />, { wrapper: Providers });
		expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();

		cacheQuery.mockReturnValue({
			data: {
				data: {
					namespaces: [
						{
							name: "session",
							version: 1,
							tier: "local",
							scope: "user",
							encrypted: true,
							ttlMs: 30_000,
							localEntries: 3,
							sharedKeys: null,
							sharedMaxKeys: null,
							hits: 0,
							misses: 0,
							staleServed: 0,
							loadFailures: 0,
							refusedWrites: 0,
							hitRatio: null,
						},
					],
					redis: { usedBytes: 10 * MB, maxBytes: null, policy: "allkeys-lru", alertPercent: 80, policyOk: false },
					circuitOpen: false,
				},
			},
		});
		rerender(<CacheView />);
		expect(screen.getByText(/used \(no limit set\)/u)).toBeTruthy();
		expect(screen.getByText("Evicting — fix maxmemory-policy")).toBeTruthy();
		expect(screen.getByText("encrypted")).toBeTruthy();
		expect(screen.queryByRole("progressbar")).toBeNull();

		cacheQuery.mockReturnValue({ data: { data: { namespaces: [], redis: null, circuitOpen: false } } });
		rerender(<CacheView />);
		expect(screen.queryByText("Redis memory")).toBeNull();
	});
});

describe("CacheView for a reader", () => {
	function ReaderProviders({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
		return (
			<UiKitTestProviders>
				<SessionAbilityProvider capabilities={[]} namespace="platform">
					{children}
				</SessionAbilityProvider>
			</UiKitTestProviders>
		);
	}

	it("offers no flush without the delete permission", () => {
		render(<CacheView />, { wrapper: ReaderProviders });

		expect(screen.queryByRole("button", { name: "Flush" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Flush tenant" })).toBeNull();
	});
});
