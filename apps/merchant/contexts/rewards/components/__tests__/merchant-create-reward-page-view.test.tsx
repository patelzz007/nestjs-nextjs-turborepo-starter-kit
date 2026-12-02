// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { RewardResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MerchantCreateRewardPageView } from "@/contexts/rewards/components/merchant-create-reward-page-view";
import type { MerchantRewardFormFieldsProps } from "@/contexts/rewards/components/merchant-reward-form-fields";
import type { SavedRewardImage } from "@/contexts/rewards/components/merchant-reward-images-field";
import { RewardEditorTextFieldSchema } from "@/contexts/rewards/lib/reward-editor-form";
import { tenantRoutes } from "@/lib/routes";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { rewardFixture } from "@/testing/rewards";
import { contextQueryState, STORE_A_LOCATION, tenantContextFixture, TWO_STORE_CONTEXT } from "@/testing/tenant-context";

const ONE_STORE_CONTEXT = tenantContextFixture({ locations: [STORE_A_LOCATION] });

interface CreateOptions {
	readonly onSuccess: (response: { readonly data: RewardResponse }, input: { readonly saveAsDraft: boolean }) => void;
	readonly onError: () => void;
}

interface CreateState {
	outcome: "ok" | "fail";
	isPending: boolean;
	pendingDraft: boolean;
	context: object;
}

const state = vi.hoisted((): CreateState => ({ outcome: "ok", isPending: false, pendingDraft: true, context: {} }));
const { createCalls, push, toastSuccess, toastError } = vi.hoisted(() => ({
	createCalls: vi.fn<(input: { readonly saveAsDraft: boolean }) => void>(),
	push: vi.fn<(href: string, options: object) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string }) => void>(),
}));

const SAVED = rewardFixture({ id: "0b6e2c1a-3d4f-4a5b-8c9d-1e2f3a4b5c99" });

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, success: toastSuccess, error: toastError } };
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: {
				context: { useQuery: (): object => state.context },
				rewards: {
					create: {
						useMutation: (options: CreateOptions): object => ({
							isPending: state.isPending,
							variables: { saveAsDraft: state.pendingDraft },
							mutate: (input: { readonly saveAsDraft: boolean }): void => {
								createCalls(input);
								if (state.outcome === "ok") {
									options.onSuccess({ data: SAVED }, input);
								} else {
									options.onError();
								}
							},
						}),
					},
				},
			},
		},
	}),
}));

const PHOTO: SavedRewardImage = { fileId: "0193f2c4-0000-7000-8000-0000000000f1", url: "https://cdn.example.com/rewards/latte.webp", sources: [] };

/** Real inputs bound to the editor stand in for the form; a button adds a ready photo; the store fields show when given. */
function FormFieldsStub({ editor, onImagesChange, stores }: MerchantRewardFormFieldsProps): React.JSX.Element {
	const { values, setField } = editor;
	const handleChange = React.useCallback(
		(event: React.ChangeEvent<HTMLInputElement>): void => {
			const field = RewardEditorTextFieldSchema.safeParse(event.currentTarget.name);
			if (field.success) {
				setField(field.data, event.currentTarget.value);
			}
		},
		[setField],
	);
	const handleAddPhoto = React.useCallback((): void => {
		onImagesChange([PHOTO]);
	}, [onImagesChange]);
	return (
		<>
			<input aria-label="Title" name="title" value={values.title} onChange={handleChange} />
			<input aria-label="Description" name="description" value={values.description} onChange={handleChange} />
			<input aria-label="Value" name="rewardValue" value={values.rewardValue} onChange={handleChange} />
			<button type="button" onClick={handleAddPhoto}>
				Add photo
			</button>
			<output aria-label="Stores">{`${values.locationScopeType ?? "unset"}:${(values.locationIds ?? []).join(",")}`}</output>
			{stores === null ? null : <p>store fields</p>}
		</>
	);
}

vi.mock("@/contexts/rewards/components/merchant-reward-form-fields", () => ({ MerchantRewardFormFields: FormFieldsStub }));
vi.mock("@/contexts/rewards/components/merchant-reward-location-fields", () => ({ MerchantRewardLocationFields: (): null => null }));
vi.mock("@/contexts/rewards/components/merchant-reward-audience-fields", () => ({ MerchantRewardAudienceFields: (): null => null }));

function renderCreate(seed: { readonly initialLocationId: string | null } = { initialLocationId: null }): void {
	renderWithAuthorization(<MerchantCreateRewardPageView tenantSlug={TEST_ORG_SLUG} defaultCategory="cafe" />, { role: "OWNER", tenantContext: seed });
}

function fillValidReward(): void {
	fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Half-price latte" } });
	fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Any size, any milk." } });
	fireEvent.change(screen.getByLabelText("Value"), { target: { value: "50" } });
	fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
}

async function press(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	state.outcome = "ok";
	state.isPending = false;
	state.pendingDraft = true;
	state.context = contextQueryState(TWO_STORE_CONTEXT);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("MerchantCreateRewardPageView", () => {
	it("saves a filled reward as a private draft, then opens its page", async () => {
		renderCreate();
		fillValidReward();

		await press("Save as draft");

		expect(createCalls).toHaveBeenCalledWith(expect.objectContaining({ tenantSlug: TEST_ORG_SLUG, saveAsDraft: true, category: "cafe" }));
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Draft saved", description: "Only your team can see it until you submit it for review." });
		expect(push).toHaveBeenCalledWith(tenantRoutes(TEST_ORG_SLUG).rewards.detail(SAVED.id), { scroll: false });
	});

	it("saves a draft when the form is submitted without a save button (Enter in a field)", async () => {
		renderCreate();
		fillValidReward();

		await act(async (): Promise<void> => {
			fireEvent.submit(screen.getByLabelText("Title").closest("form") ?? screen.getByLabelText("Title"));
			await Promise.resolve();
		});

		expect(createCalls).toHaveBeenCalledWith(expect.objectContaining({ saveAsDraft: true }));
	});

	it("submits a filled reward for review", async () => {
		renderCreate();
		fillValidReward();

		await press("Submit for review");

		expect(createCalls).toHaveBeenCalledWith(expect.objectContaining({ saveAsDraft: false }));
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Submitted for review", description: "It's reviewed before it goes live." });
	});

	it("saves nothing until the reward is complete", async () => {
		renderCreate();

		await press("Submit for review");

		expect(createCalls).not.toHaveBeenCalled();
	});

	it("says when the reward could not be saved, and stays on the form", async () => {
		state.outcome = "fail";
		renderCreate();
		fillValidReward();

		await press("Save as draft");

		expect(toastError).toHaveBeenCalledWith({ title: "Reward not saved", description: "Check your connection and try again." });
		expect(push).not.toHaveBeenCalled();
	});

	it("shows which save is running", () => {
		state.isPending = true;
		state.pendingDraft = false;
		renderCreate();

		expect(screen.getByRole("button", { name: "Submitting…" }).hasAttribute("disabled")).toBe(true);
		expect(screen.getByRole("button", { name: "Save as draft" }).hasAttribute("disabled")).toBe(true);
	});

	it("shows the draft save running", () => {
		state.isPending = true;
		state.pendingDraft = true;
		renderCreate();

		expect(screen.getByRole("button", { name: "Saving…" })).toBeTruthy();
	});

	it("limits a new reward to the store being worked in, when the business has several", () => {
		const [first] = TWO_STORE_CONTEXT.locations;
		renderCreate({ initialLocationId: first?.id ?? null });

		expect(screen.getByLabelText("Stores").textContent).toBe(`SELECTED:${first?.id ?? ""}`);
		expect(screen.getByText("store fields")).toBeTruthy();
	});

	it("offers every store, and no store choice, to a business with one store", () => {
		state.context = contextQueryState(ONE_STORE_CONTEXT);
		renderCreate();

		expect(screen.getByLabelText("Stores").textContent).toBe("ALL_LOCATIONS:");
		expect(screen.queryByText("store fields")).toBeNull();
	});
});
