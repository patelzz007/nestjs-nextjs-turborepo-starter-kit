// @vitest-environment jsdom
// The reward page's minimum tier: saved on change (only when it is a change), with a toast either way. The tier
// select is a plain button per tier here — its own suite covers the real select.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CustomerTierSchema, type CustomerTier, type RewardResponse } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { rewardFixture } from "@/testing/rewards";

interface MutationCallbacks {
	readonly onSuccess: (response: object) => void;
	readonly onError: () => void;
}

const script = vi.hoisted((): { outcome: "success" | "error"; readonly calls: object[] } => ({ outcome: "success", calls: [] }));
const applied = vi.hoisted(() => vi.fn<(queryClient: object, tenantSlug: string, response: object) => Promise<void>>(() => Promise.resolve()));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: {
				rewards: {
					setMinimumTier: {
						useMutation: (callbacks: MutationCallbacks): object => ({
							isPending: false,
							mutate: (input: object): void => {
								script.calls.push(input);
								if (script.outcome === "success") {
									callbacks.onSuccess({ data: input });
								} else {
									callbacks.onError();
								}
							},
						}),
					},
				},
			},
		},
	}),
}));
interface TierButtonProps {
	readonly tier: CustomerTier;
	readonly onValueChange: (tier: CustomerTier) => void;
}

/** One tier of the stand-in select: a button that picks it. */
function TierButton({ tier, onValueChange }: TierButtonProps): React.JSX.Element {
	const handleClick = React.useCallback((): void => {
		onValueChange(tier);
	}, [onValueChange, tier]);
	return (
		<button type="button" onClick={handleClick}>
			{tier}
		</button>
	);
}

/** The stand-in select: a button per tier, every one reporting (even the tier already chosen). */
function TierButtons({ onValueChange }: { readonly onValueChange: (tier: CustomerTier) => void }): React.JSX.Element {
	return (
		<>
			{CustomerTierSchema.options.map((tier) => (
				<TierButton key={tier} tier={tier} onValueChange={onValueChange} />
			))}
		</>
	);
}

vi.mock("@workspace/client/lib/contexts/tiers", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/client/lib/contexts/tiers")>()),
	MinimumTierSelect: TierButtons,
}));
vi.mock("@/contexts/rewards/lib/query-cache", () => ({ applyMerchantRewardChange: applied }));

const { MerchantRewardMinimumTier } = await import("@/contexts/rewards/components/merchant-reward-minimum-tier");

const REWARD: RewardResponse = rewardFixture({ status: "PUBLISHED", audienceType: "EVERYONE", referralsEnabled: false, minimumTier: "BRONZE" });

function renderTier(reward: RewardResponse = REWARD, canManage = true): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MerchantRewardMinimumTier tenantSlug="acme" reward={reward} canManage={canManage} />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	script.outcome = "success";
	script.calls.length = 0;
	vi.spyOn(toastMessage, "success").mockReturnValue("toast");
	vi.spyOn(toastMessage, "error").mockReturnValue("toast");
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("MerchantRewardMinimumTier", () => {
	it("saves a new minimum tier, updates the cached reward and says claims made stay good", () => {
		renderTier();
		fireEvent.click(screen.getByRole("button", { name: "GOLD" }));

		expect(script.calls).toEqual([{ tenantSlug: "acme", rewardId: REWARD.id, minimumTier: "GOLD" }]);
		expect(applied).toHaveBeenCalledWith(expect.anything(), "acme", { data: { tenantSlug: "acme", rewardId: REWARD.id, minimumTier: "GOLD" } });
		expect(toastMessage.success).toHaveBeenCalledWith({ title: "Minimum tier saved", description: "Claims already made stay good." });
	});

	it("asks the API nothing when the tier picked is the one it has", () => {
		renderTier();
		fireEvent.click(screen.getByRole("button", { name: "BRONZE" }));

		expect(script.calls).toEqual([]);
	});

	it("says when the tier could not be saved", () => {
		script.outcome = "error";
		renderTier();
		fireEvent.click(screen.getByRole("button", { name: "SILVER" }));

		expect(toastMessage.error).toHaveBeenCalledWith({ title: "Minimum tier not saved", description: "Check your connection and try again." });
	});

	it("only names the tier for a member who cannot manage rewards", () => {
		renderTier(REWARD, false);

		expect(screen.queryByRole("button")).toBeNull();
	});
});
