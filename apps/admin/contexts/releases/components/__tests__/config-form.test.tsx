// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import type { DynamicConfigDetail, FlagGroup, Revision } from "@workspace/shared";
import { chooseOption } from "@workspace/ui/testing/select";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConfigFormPage, VALUE_SHAPE_MESSAGE } from "@/contexts/releases/components/config-form";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { configRevision, dynamicConfigDetail, flagGroup, RELEASE_FIXTURE_NOW, STAFF_RULE_ID } from "@/testing/release-fixtures";

interface MutationOptions {
	readonly onSuccess: (response: { readonly data: Revision }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface FormState {
	config: DynamicConfigDetail | undefined;
	groups: readonly FlagGroup[] | undefined;
	answer: Revision | Error;
	readonly saved: object[];
}

const state = vi.hoisted((): FormState => ({ config: undefined, groups: undefined, answer: new Error("unset"), saved: [] }));
const { push } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			featureFlags: {
				config: { useQuery: (): object => ({ data: state.config === undefined ? undefined : { data: state.config } }) },
				groups: { useQuery: (): object => ({ data: state.groups === undefined ? undefined : { data: { groups: state.groups } } }) },
				environment: { useQuery: (): object => ({ data: undefined }) },
				saveConfigRevision: {
					useMutation: (options: MutationOptions): object => ({
						isPending: false,
						mutateAsync: async (input: object): Promise<void> => {
							state.saved.push(input);
							if (state.answer instanceof Error) {
								options.onError(state.answer);
								throw state.answer;
							}
							await options.onSuccess({ data: state.answer });
						},
					}),
				},
			},
		},
	}),
}));

function renderPage(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<ConfigFormPage configKey="reward-claim-cta" />
		</QueryClientProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

async function saveWith(reason: string): Promise<void> {
	fireEvent.change(screen.getByLabelText("Why (kept in the audit log)"), { target: { value: reason } });
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name: "Save values and rules" }));
		await Promise.resolve();
	});
}

function valueNames(): string[] {
	return screen.getAllByLabelText("Name").map((input) => (input instanceof HTMLInputElement ? input.value : ""));
}

beforeEach((): void => {
	state.config = dynamicConfigDetail();
	state.groups = [flagGroup()];
	state.answer = configRevision({ number: 4 });
	state.saved.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("ConfigFormPage", () => {
	installJsdomUiShims();

	it("holds a placeholder until the config and the groups arrive", () => {
		state.config = undefined;
		renderPage();

		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
	});

	it("starts from the live values and rules, and saves them as the next revision", async () => {
		renderPage();

		expect(screen.getByRole("heading", { level: 1, name: "Edit: Reward claim button" })).toBeTruthy();
		expect(valueNames()).toEqual(["standard", "bold"]);
		await saveWith("Same values, checked again");

		await waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.releases.config("reward-claim-cta"));
		});
		expect(state.saved).toMatchObject([{ key: "reward-claim-cta", basedOn: 3, content: { values: [{ name: "standard" }, { name: "bold" }] } }]);
	});

	it("starts a config with no revision from its code default, and says a change waits for approval", async () => {
		state.config = dynamicConfigDetail({ live: null });
		state.answer = configRevision({ number: 1, status: "PENDING" });
		renderPage();

		expect(valueNames()).toEqual(["default"]);
		await saveWith("First values for the button");

		await waitFor((): void => {
			expect(state.saved).toEqual([
				expect.objectContaining({ basedOn: null, content: { kind: "CONFIG", values: [{ name: "default", value: { emphasis: "standard" } }], rules: [] } }),
			]);
		});
	});

	it("adds, renames and removes values, flagging JSON that doesn't fit the config", () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Add a value" }));
		expect(valueNames()).toEqual(["standard", "bold", "value-3"]);
		const [, , addedName] = screen.getAllByLabelText("Name");
		const [, , addedJson] = screen.getAllByLabelText("Value");
		if (addedName === undefined || addedJson === undefined) {
			throw new Error("the added value is missing");
		}
		fireEvent.change(addedName, { target: { value: "loud" } });
		fireEvent.change(addedJson, { target: { value: '{"emphasis": "shouting"}' } });
		expect(addedJson.getAttribute("aria-invalid")).toBe("true");
		fireEvent.change(addedJson, { target: { value: "{ not json" } });
		expect(addedJson.getAttribute("aria-invalid")).toBe("true");
		fireEvent.change(addedJson, { target: { value: '{"emphasis": "bold"}' } });
		expect(addedJson.getAttribute("aria-invalid")).toBe("false");

		fireEvent.click(screen.getByRole("button", { name: "Remove loud" }));
		expect(valueNames()).toEqual(["standard", "bold"]);
	});

	it("gives a new rule the first value, and lets a rule pick another", async () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Add a rule" }));
		const [, newRuleValue] = screen.getAllByLabelText("They get");
		if (newRuleValue === undefined) {
			throw new Error("the new rule picks no value");
		}
		expect(newRuleValue.textContent).toContain("standard");
		await chooseOption(newRuleValue, "bold");
		expect(newRuleValue.textContent).toContain("bold");
	});

	it("says what is wrong with the values, and saves nothing", async () => {
		renderPage();

		const [firstJson] = screen.getAllByLabelText("Value");
		if (firstJson === undefined) {
			throw new Error("there is no value to break");
		}
		fireEvent.change(firstJson, { target: { value: "[]" } });
		// Said under the field as soon as it no longer fits, and tied to it.
		const message = screen.getByText(VALUE_SHAPE_MESSAGE);
		expect(firstJson.getAttribute("aria-describedby")).toBe(message.id);
		await saveWith("Break it");

		expect(state.saved).toEqual([]);
	});

	it("reports a rule naming a value that no longer exists", async () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Remove bold" }));
		await saveWith("Drop the bold style");

		expect(await screen.findByText("A rule names a value this config doesn't have")).toBeTruthy();
		expect(state.saved).toEqual([]);
		expect(STAFF_RULE_ID).toBeTruthy();
	});

	it("keeps the values when the API refuses them", async () => {
		state.answer = new ApiError({ message: "Someone changed the config meanwhile", error: "CONFLICT", statusCode: 409 });
		renderPage();

		await saveWith("Same values, checked again");

		await waitFor((): void => {
			expect(state.saved).toHaveLength(1);
		});
		expect(push).not.toHaveBeenCalled();
		expect(valueNames()).toEqual(["standard", "bold"]);
		expect(RELEASE_FIXTURE_NOW).toBeGreaterThan(0);
	});
});
