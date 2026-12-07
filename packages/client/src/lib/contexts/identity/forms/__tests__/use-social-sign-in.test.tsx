// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import type { Envelope, LoginClientResponse, SocialCompleteInput, SocialProvidersResponse, SocialStartInput, SocialStartResponse } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { envelopeFixture, userFixture } from "../../../../../testing/auth-fixtures";
import { SOCIAL_SIGN_IN_LABELS } from "../social-sign-in";
import { useSocialLinkStart, useSocialProviders, useSocialSignIn } from "../use-social-sign-in";

type StartAnswer = Promise<Envelope<SocialStartResponse>>;
type CompleteAnswer = Promise<Envelope<LoginClientResponse>>;

const BINDING = "ab".repeat(32);
const STATE = "cd".repeat(32);
const AUTHORIZATION_URL = `https://idp.test/authorize?state=${STATE}`;

const mocks = vi.hoisted(() => ({
	providers: vi.fn<() => { readonly data: Envelope<SocialProvidersResponse> | undefined }>(),
	socialStart: vi.fn<(input: SocialStartInput) => StartAnswer>(),
	socialComplete: vi.fn<(input: SocialCompleteInput) => CompleteAnswer>(),
	socialLinkStart: vi.fn<(input: SocialStartInput) => StartAnswer>(),
	socialLinkComplete: vi.fn<(input: SocialCompleteInput) => Promise<Envelope<{ readonly message: string }>>>(),
	leaveForProvider: vi.fn<(url: string) => void>(),
}));

vi.mock("../leave-for-provider", () => ({ leaveForProvider: mocks.leaveForProvider }));

/** A mutation procedure of the faked API: `useMutation` answers `mutateAsync`. */
function fakeMutation<TMutate>(mutateAsync: TMutate): { readonly useMutation: () => { readonly mutateAsync: TMutate } } {
	return { useMutation: () => ({ mutateAsync }) };
}

vi.mock("../../index", () => {
	const api = {
		auth: {
			socialProviders: { useQuery: mocks.providers },
			socialStart: fakeMutation(mocks.socialStart),
			socialComplete: fakeMutation(mocks.socialComplete),
			socialLinkStart: fakeMutation(mocks.socialLinkStart),
			socialLinkComplete: fakeMutation(mocks.socialLinkComplete),
		},
	};
	return { useAuth: (): { readonly api: typeof api } => ({ api }) };
});

function started(): StartAnswer {
	return Promise.resolve(envelopeFixture({ authorizationUrl: AUTHORIZATION_URL, binding: BINDING }));
}

beforeEach(() => {
	mocks.providers.mockReturnValue({ data: envelopeFixture({ providers: ["GOOGLE", "GITHUB"] }) });
	for (const start of [mocks.socialStart, mocks.socialLinkStart]) {
		start.mockImplementation(started);
	}
});

afterEach(() => {
	vi.clearAllMocks();
	window.sessionStorage.clear();
});

describe("useSocialProviders", () => {
	it("answers the offered providers, and none while they load", () => {
		expect(renderHook(useSocialProviders).result.current).toEqual(["GOOGLE", "GITHUB"]);

		mocks.providers.mockReturnValue({ data: undefined });
		expect(renderHook(useSocialProviders).result.current).toEqual([]);
	});
});

describe("useSocialSignIn", () => {
	// One procedure for every app (F-02): the app's own client type travels on the call.
	it("starts a sign-in: keeps the binding for this tab, then leaves for the provider", async () => {
		const { result } = renderHook(useSocialSignIn);

		await result.current.start("GOOGLE");

		expect(mocks.socialStart).toHaveBeenCalledWith({ provider: "GOOGLE" });
		expect(JSON.parse(window.sessionStorage.getItem(`social-sign-in:${STATE}`) ?? "null")).toEqual({ binding: BINDING, purpose: "SIGN_IN" });
		expect(mocks.leaveForProvider).toHaveBeenCalledWith(AUTHORIZATION_URL);
	});

	it("finishes a sign-in with the kept binding, answering what a password answers", async () => {
		const answer = envelopeFixture<LoginClientResponse>({ user: userFixture() });
		mocks.socialComplete.mockResolvedValue(answer);
		const { result } = renderHook(useSocialSignIn);
		await result.current.start("GOOGLE");

		await expect(result.current.finish({ state: STATE, code: "code-1", error: null })).resolves.toEqual({ kind: "signed-in", answer });
		expect(mocks.socialComplete).toHaveBeenCalledWith({ state: STATE, code: "code-1", binding: BINDING });
	});

	it("finishes a link started from the settings", async () => {
		mocks.socialLinkComplete.mockResolvedValue(envelopeFixture({ message: "Linked" }));
		const link = renderHook(useSocialLinkStart).result.current;
		await link("GITHUB");
		expect(mocks.socialLinkStart).toHaveBeenCalledWith({ provider: "GITHUB" });
		expect(mocks.leaveForProvider).toHaveBeenCalledWith(AUTHORIZATION_URL);

		const { result } = renderHook(useSocialSignIn);
		await expect(result.current.finish({ state: STATE, code: "code-2", error: null })).resolves.toEqual({ kind: "linked" });
		expect(mocks.socialLinkComplete).toHaveBeenCalledWith({ state: STATE, code: "code-2", binding: BINDING });
		expect(mocks.socialComplete).not.toHaveBeenCalled();
	});

	it("refuses a callback this tab did not start, without calling the API", async () => {
		const { result } = renderHook(useSocialSignIn);

		await expect(result.current.finish({ state: STATE, code: "code-1", error: null })).resolves.toEqual({ kind: "refused", message: SOCIAL_SIGN_IN_LABELS.otherTab });
		expect(mocks.socialComplete).not.toHaveBeenCalled();
	});
});
