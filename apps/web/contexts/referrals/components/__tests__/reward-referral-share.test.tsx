// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RewardReferralShare } from "@/contexts/referrals/components/reward-referral-share";
import { referralLinkPath } from "@/contexts/referrals/lib/referral-link";

const REWARD_ID = "00000000-0000-4000-8000-000000000001";
const TOKEN = "attribution-token";
/** How long "Link copied" stays (mirrors the component's constant). */
const COPIED_FEEDBACK_MS = 2_000;

/** The callbacks the component hands `useMutation`. */
interface CreateLinkOptions {
	readonly onSuccess: (envelope: { readonly data: { readonly attributionToken: string } }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

/** How the next `createLink` call settles. */
interface ShareState {
	isAuthenticated: boolean;
	isPending: boolean;
	outcome: { readonly ok: true } | { readonly ok: false; readonly error: Error };
	readonly inputs: object[];
	settled: Promise<void>;
}

const state = vi.hoisted((): ShareState => ({ isAuthenticated: true, isPending: false, outcome: { ok: true }, inputs: [], settled: Promise.resolve() }));
const toastError = vi.hoisted(() => vi.fn<(message: { readonly title: string; readonly description?: string }) => void>());

vi.mock("@/contexts/identity", () => ({ useWebSession: (): object => ({ isAuthenticated: state.isAuthenticated }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			referrals: {
				createLink: {
					useMutation: (options: CreateLinkOptions): object => ({
						isPending: state.isPending,
						mutate: (input: object): void => {
							state.inputs.push(input);
							if (state.outcome.ok) {
								state.settled = options.onSuccess({ data: { attributionToken: TOKEN } });
								return;
							}
							options.onError(state.outcome.error);
							state.settled = Promise.resolve();
						},
					}),
				},
			},
		},
	}),
}));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, error: toastError } };
});

const LINK = new URL(referralLinkPath(REWARD_ID, TOKEN), window.location.origin).toString();

const writeText = vi.fn<(text: string) => Promise<void>>();
const share = vi.fn<(data: ShareData) => Promise<void>>();

function renderShare(): void {
	render(<RewardReferralShare rewardId={REWARD_ID} rewardTitle="Free coffee" />);
}

async function clickShare(): Promise<void> {
	fireEvent.click(screen.getByRole("button", { name: /share with a friend/iu }));
	await act(async (): Promise<void> => {
		await state.settled;
	});
}

beforeEach((): void => {
	state.isAuthenticated = true;
	state.isPending = false;
	state.outcome = { ok: true };
	state.inputs.length = 0;
	writeText.mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.useRealTimers();
	Reflect.deleteProperty(navigator, "share");
});

describe("RewardReferralShare", () => {
	it("is not offered to a visitor who is not signed in", () => {
		state.isAuthenticated = false;
		renderShare();

		expect(screen.queryByRole("button")).toBeNull();
	});

	it("mints a link for this reward and copies it where the browser has no share sheet, then resets the label", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		renderShare();

		await clickShare();

		expect(state.inputs).toEqual([{ rewardId: REWARD_ID }]);
		await act(async (): Promise<void> => {
			await Promise.resolve();
		});
		expect(writeText).toHaveBeenCalledWith(LINK);
		expect(screen.getByRole("button", { name: "Link copied" })).toBeTruthy();

		act((): void => {
			vi.advanceTimersByTime(COPIED_FEEDBACK_MS);
		});
		expect(screen.getByRole("button", { name: "Share with a friend" })).toBeTruthy();
	});

	it("hands the link to the system share sheet where there is one, without copying it", async () => {
		share.mockResolvedValue(undefined);
		Object.defineProperty(navigator, "share", { configurable: true, value: share });
		renderShare();

		await clickShare();

		expect(share).toHaveBeenCalledWith({ title: "Free coffee", url: LINK });
		expect(writeText).not.toHaveBeenCalled();
		expect(toastError).not.toHaveBeenCalled();
	});

	it("treats a share sheet closed without sharing as the person's choice, not an error", async () => {
		share.mockRejectedValue(new Error("AbortError"));
		Object.defineProperty(navigator, "share", { configurable: true, value: share });
		renderShare();

		await clickShare();

		expect(toastError).not.toHaveBeenCalled();
		expect(screen.getByRole("button", { name: "Share with a friend" })).toBeTruthy();
	});

	it("says the copy failed, not the link, when the browser refuses the clipboard", async () => {
		writeText.mockRejectedValue(new Error("denied"));
		renderShare();

		await clickShare();

		await waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith({ title: "Could not copy the link", description: "Your browser blocked the clipboard. Try again, or share from a phone." });
		});
		expect(screen.queryByRole("button", { name: "Link copied" })).toBeNull();
	});

	it("explains a reward that cannot be shared", async () => {
		state.outcome = { ok: false, error: new ApiError({ message: "not referable", error: "REFERRAL_REWARD_NOT_REFERABLE", statusCode: 409 }) };
		renderShare();

		await clickShare();

		expect(toastError).toHaveBeenCalledWith({ title: "Could not create a link", description: "This reward cannot be shared right now." });
	});

	it("passes any other failure's own message on", async () => {
		state.outcome = { ok: false, error: new Error("Too many unused links") };
		renderShare();

		await clickShare();

		expect(toastError).toHaveBeenCalledWith({ title: "Could not create a link", description: "Too many unused links" });
	});

	it("cannot be pressed again while a link is being made", () => {
		state.isPending = true;
		renderShare();

		expect(screen.getByRole("button", { name: /share with a friend/iu }).hasAttribute("disabled")).toBe(true);
	});

	it("forwards its ref to the button", () => {
		const ref = React.createRef<HTMLButtonElement>();
		render(<RewardReferralShare ref={ref} rewardId={REWARD_ID} rewardTitle="Free coffee" />);

		expect(ref.current?.tagName).toBe("BUTTON");
	});
});
