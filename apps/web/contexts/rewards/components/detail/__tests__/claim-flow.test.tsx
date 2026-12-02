// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLAIM_OPTIONS_LOADING_LABELS } from "@/components/loading/loading-labels";
import { RewardClaimFlow } from "@/contexts/rewards/components/detail/claim-flow";
import { walletClaimPath } from "@/lib/routes";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";

const REWARD_ID = "00000000-0000-4000-8000-000000000001";
const VERIFIED_PHONE = "+60123456789";

interface Checkout {
	readonly hasAcceptedLegal: boolean;
	readonly phoneVerified: boolean;
	readonly phone: string | null;
}

/** What a mutation's caller asked for, and how it settles: the component's own onSuccess / onError run. */
interface ScriptedMutation {
	readonly inputs: object[];
	outcome: { readonly ok: true; readonly data: object } | { readonly ok: false; readonly error: Error } | "pending";
}

/** The callbacks the component passes to `useMutation` (its own, typed against the real API). */
interface MutationOptions {
	readonly onSuccess?: (response: { readonly data: object }) => void;
	readonly onError?: (error: Error) => void;
}

/** What the replaced modules read and record. */
interface FlowState {
	checkout: Checkout | undefined;
	refetches: number;
	emphasis: "standard" | "bold";
	readonly pushed: string[];
	readonly mutations: Map<string, ScriptedMutation>;
}

const state = vi.hoisted((): FlowState => ({ checkout: undefined, refetches: 0, emphasis: "standard", pushed: [], mutations: new Map() }));

function scripted(name: string): ScriptedMutation {
	const existing = state.mutations.get(name);
	if (existing !== undefined) {
		return existing;
	}
	const created: ScriptedMutation = { inputs: [], outcome: { ok: true, data: {} } };
	state.mutations.set(name, created);
	return created;
}

/** A mutation whose `mutateAsync` settles the way the test scripted, through the component's own callbacks. */
function useScriptedMutation(name: string, options: MutationOptions = {}): { readonly isPending: boolean; readonly mutateAsync: (input: object) => Promise<void> } {
	const script = scripted(name);
	return {
		isPending: script.outcome === "pending",
		mutateAsync: (input: object): Promise<void> => {
			script.inputs.push(input);
			if (script.outcome === "pending") {
				return Promise.resolve();
			}
			if (script.outcome.ok) {
				options.onSuccess?.({ data: script.outcome.data });
			} else {
				options.onError?.(script.outcome.error);
			}
			return Promise.resolve();
		},
	};
}

type ScriptedHook = ReturnType<typeof useScriptedMutation>;

/** The checkout-status query as the component reads it. */
interface StatusQuery {
	readonly data: { readonly data: Checkout } | undefined;
	refetch(): Promise<void>;
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			legal: {
				status: {
					useQuery: (): StatusQuery => ({
						data: state.checkout === undefined ? undefined : { data: state.checkout },
						refetch: (): Promise<void> => Promise.resolve(void (state.refetches += 1)),
					}),
				},
				accept: { useMutation: (options?: MutationOptions): ScriptedHook => useScriptedMutation("accept", options) },
			},
			claims: {
				otp: { useMutation: (options?: MutationOptions): ScriptedHook => useScriptedMutation("otp", options) },
				create: { useMutation: (options?: MutationOptions): ScriptedHook => useScriptedMutation("create", options) },
			},
		},
	}),
}));

vi.mock("@workspace/client/lib/contexts/feature-flags", () => ({
	useDynamicConfig: (): { readonly emphasis: FlowState["emphasis"] } => ({ emphasis: state.emphasis }),
}));

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({
	useProgressRouter: (): { readonly push: (href: string) => void } => ({ push: (href: string): void => void state.pushed.push(href) }),
}));

// The countdown's own timing is claim-hold-countdown.test.tsx's; here it only needs to be able to run out.
vi.mock("@/contexts/rewards/components/detail/claim-hold-countdown", () => ({
	ClaimHoldCountdown: ({ onExpired }: { readonly onExpired: () => void }): React.JSX.Element => (
		<button type="button" onClick={onExpired}>
			Let the hold run out
		</button>
	),
}));

/** What the flow told its page: messages, failed claims, and holds started (true) or ended (false). */
interface Harness {
	readonly messages: string[];
	readonly failures: number[];
	readonly holds: boolean[];
}

function renderFlow(): Harness {
	const onMessage = vi.fn<(message: string) => void>();
	const onClaimFailed = vi.fn<() => void>();
	const onHoldChanged = vi.fn<(holding: boolean) => void>();
	render(<RewardClaimFlow rewardId={REWARD_ID} onMessage={onMessage} onClaimFailed={onClaimFailed} onHoldChanged={onHoldChanged} />, { wrapper: ClientTestProviders });
	return {
		get messages(): string[] {
			return onMessage.mock.calls.map(([message]): string => message);
		},
		get failures(): number[] {
			return onClaimFailed.mock.calls.map((): number => 1);
		},
		get holds(): boolean[] {
			return onHoldChanged.mock.calls.map(([holding]): boolean => holding);
		},
	};
}

function button(name: string | RegExp): HTMLElement {
	return screen.getByRole("button", { name });
}

function typeInto(label: string, value: string): void {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function press(name: string | RegExp): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(button(name));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	state.checkout = { hasAcceptedLegal: false, phoneVerified: false, phone: null };
	state.refetches = 0;
	state.emphasis = "standard";
	state.pushed.length = 0;
	state.mutations.clear();
});

afterEach((): void => {
	cleanup();
});

describe("RewardClaimFlow: before the person can claim", () => {
	it("shows the claim-options skeleton while their checkout status loads", () => {
		state.checkout = undefined;
		renderFlow();

		expect(screen.getByRole("status").textContent).toContain(CLAIM_OPTIONS_LOADING_LABELS.loading);
	});

	it("asks for the terms first, records the versions accepted, and moves on to the phone", async () => {
		const harness = renderFlow();

		await press("Accept & continue");

		expect(scripted("accept").inputs).toEqual([{ termsVersion: "1.0", privacyVersion: "1.0" }]);
		expect(harness.messages).toEqual(["Terms accepted."]);
		expect(state.refetches).toBe(1);
		expect(button("Send OTP")).toBeTruthy();
	});

	it("disables the terms button while it saves", () => {
		scripted("accept").outcome = "pending";
		renderFlow();

		expect(button("Saving…").hasAttribute("disabled")).toBe(true);
	});
});

describe("RewardClaimFlow: an unverified phone", () => {
	beforeEach((): void => {
		state.checkout = { hasAcceptedLegal: true, phoneVerified: false, phone: null };
	});

	it("refuses a phone number too short to be one, sending nothing", async () => {
		const harness = renderFlow();
		typeInto("Mobile number", "  1234  ");

		await press("Send OTP");

		expect(harness.messages).toEqual(["Enter a valid phone number."]);
		expect(scripted("otp").inputs).toEqual([]);
	});

	it("sends a code to the trimmed number, holds the reward and asks for the code", async () => {
		scripted("otp").outcome = { ok: true, data: { holdExpiresAt: Date.now() + 600_000 } };
		const harness = renderFlow();
		typeInto("Mobile number", " +60111222333 ");

		await press("Send OTP");

		expect(scripted("otp").inputs).toEqual([{ rewardId: REWARD_ID, phone: "+60111222333" }]);
		expect(harness.holds).toEqual([true]);
		expect(harness.messages.at(-1)).toContain("OTP sent");
		expect(screen.getByLabelText("6-digit OTP")).toBeTruthy();
		expect(button("Let the hold run out")).toBeTruthy();
	});

	it("says why when no code could be sent, and lets the page refresh the reward", async () => {
		scripted("otp").outcome = { ok: false, error: new Error("network down") };
		const harness = renderFlow();
		typeInto("Mobile number", "+60111222333");

		await press("Send OTP");

		expect(harness.failures).toHaveLength(1);
		expect(harness.messages.at(-1)).toBeTruthy();
		expect(button("Send OTP")).toBeTruthy();
	});

	it("needs all six digits of the code, then claims with it and opens the claim in the wallet", async () => {
		scripted("otp").outcome = { ok: true, data: { holdExpiresAt: Date.now() + 600_000 } };
		scripted("create").outcome = { ok: true, data: { claim: { id: "claim-1" }, backupCode: "BK-42" } };
		const harness = renderFlow();
		typeInto("Mobile number", "+60111222333");
		await press("Send OTP");

		typeInto("6-digit OTP", "12345");
		await press("Verify & claim");
		expect(harness.messages.at(-1)).toBe("Enter the 6-digit OTP.");
		expect(scripted("create").inputs).toEqual([]);

		typeInto("6-digit OTP", "123456");
		await press("Verify & claim");

		expect(scripted("create").inputs).toEqual([{ rewardId: REWARD_ID, phone: "+60111222333", otp: "123456" }]);
		expect(harness.messages.at(-1)).toBe("Claim successful! Backup code: BK-42");
		expect(state.pushed).toEqual([walletClaimPath("claim-1")]);
	});

	it("disables the code claim while it is in flight", async () => {
		scripted("otp").outcome = { ok: true, data: { holdExpiresAt: Date.now() + 600_000 } };
		renderFlow();
		typeInto("Mobile number", "+60111222333");
		await press("Send OTP");
		scripted("create").outcome = "pending";
		typeInto("6-digit OTP", "123456");

		expect(button("Claiming…").hasAttribute("disabled")).toBe(true);
	});

	it("starts over when the hold runs out: the code is cleared and a new one must be requested", async () => {
		scripted("otp").outcome = { ok: true, data: { holdExpiresAt: Date.now() + 600_000 } };
		const harness = renderFlow();
		typeInto("Mobile number", "+60111222333");
		await press("Send OTP");
		typeInto("6-digit OTP", "123456");

		await press("Let the hold run out");

		expect(harness.holds).toEqual([true, false]);
		expect(harness.messages.at(-1)).toContain("Your hold ended");
		expect(button("Send OTP")).toBeTruthy();
	});

	it("goes back to the code request when the number changes after a code was sent", async () => {
		scripted("otp").outcome = { ok: true, data: { holdExpiresAt: Date.now() + 600_000 } };
		renderFlow();
		typeInto("Mobile number", "+60111222333");
		await press("Send OTP");

		typeInto("Mobile number", "+60111222444");

		expect(button("Send OTP")).toBeTruthy();
		expect(screen.queryByLabelText("6-digit OTP")).toBeNull();
	});

	it("shows the code step without a countdown when the hold came back without an end time", async () => {
		scripted("otp").outcome = { ok: true, data: { holdExpiresAt: null } };
		renderFlow();
		typeInto("Mobile number", "+60111222333");
		await press("Send OTP");

		expect(screen.queryByRole("button", { name: "Let the hold run out" })).toBeNull();
		expect(screen.getByLabelText("6-digit OTP")).toBeTruthy();
	});
});

describe("RewardClaimFlow: a verified phone", () => {
	beforeEach((): void => {
		state.checkout = { hasAcceptedLegal: true, phoneVerified: true, phone: VERIFIED_PHONE };
	});

	it("claims straight away on the verified number, without a code", async () => {
		scripted("create").outcome = { ok: true, data: { claim: { id: "claim-2" }, backupCode: "BK-1" } };
		renderFlow();

		expect(screen.getByDisplayValue(VERIFIED_PHONE).id).toBe("claim-phone");
		await press("Claim reward");

		expect(scripted("create").inputs).toEqual([{ rewardId: REWARD_ID, phone: VERIFIED_PHONE }]);
		expect(state.pushed).toEqual([walletClaimPath("claim-2")]);
	});

	it("asks for the terms again when the API says they changed, and lets the page refresh", async () => {
		scripted("create").outcome = { ok: false, error: new Error("LEGAL_ACCEPTANCE_REQUIRED") };
		const harness = renderFlow();

		await press("Claim reward");

		expect(harness.failures).toHaveLength(1);
		expect(button("Accept & continue")).toBeTruthy();
	});

	it("stays on the claim step for any other refusal", async () => {
		scripted("create").outcome = { ok: false, error: new Error("REWARD_OUT_OF_STOCK") };
		const harness = renderFlow();

		await press("Claim reward");

		expect(harness.failures).toHaveLength(1);
		expect(button("Claim reward")).toBeTruthy();
	});

	it("disables the claim button while the claim is in flight", () => {
		scripted("create").outcome = "pending";
		renderFlow();

		expect(button("Claiming…").hasAttribute("disabled")).toBe(true);
	});

	it("makes the claim button bold when the claim-button experiment says so", () => {
		state.emphasis = "bold";
		renderFlow();

		expect(button("Claim reward").getAttribute("class")).toContain("w-full");
	});
});

describe("RewardClaimFlow: edges", () => {
	it("disables the code button while a code is being sent", () => {
		state.checkout = { hasAcceptedLegal: true, phoneVerified: false, phone: null };
		scripted("otp").outcome = "pending";
		renderFlow();

		expect(button("Sending…").hasAttribute("disabled")).toBe(true);
	});

	it("refuses to claim on a verified number too short to be one, sending nothing", async () => {
		state.checkout = { hasAcceptedLegal: true, phoneVerified: true, phone: "+60123" };
		const harness = renderFlow();

		await press("Claim reward");

		expect(harness.messages).toEqual(["Enter a valid phone number."]);
		expect(scripted("create").inputs).toEqual([]);
	});
});
