// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { BroadcastDraftSchema, LIST_MAX_LIMIT, type BroadcastDraftInput, type BroadcastResponse, type BroadcastWeeklyAllowance } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MerchantBroadcastComposerProps } from "@/contexts/notifications/components/merchant-broadcast-composer";
import {
	BroadcastUnavailable,
	MerchantEditBroadcastPageView,
	MerchantNewBroadcastPageView,
	sendBlockedReasonOf,
} from "@/contexts/notifications/components/merchant-broadcast-editor-pages";
import { tenantRoutes } from "@/lib/routes";
import { broadcastFixture } from "@/testing/broadcasts";
import { z } from "zod";

const TENANT = "brew-and-bean";
const SAVED = broadcastFixture({ id: "0193f2c4-0000-7000-8000-0000000000b9" });

interface QueryStub<TData> {
	readonly data: { readonly data: TData } | undefined;
	readonly isError?: boolean;
	readonly error?: Error | null;
}

/** A customer as the by-id lookup answers. */
interface PickedCustomer {
	readonly userId: string;
	readonly fullName: string;
	readonly maskedEmail: string;
}

interface EditorState {
	timeZone: string | undefined;
	allowance: BroadcastWeeklyAllowance | undefined;
	broadcast: QueryStub<BroadcastResponse>;
	canPublish: boolean;
	customersById: ReadonlyMap<string, PickedCustomer>;
	readonly lookupAnswers: Map<string, object>;
}

const state = vi.hoisted((): EditorState => ({
	timeZone: "Asia/Kuala_Lumpur",
	allowance: undefined,
	broadcast: { data: undefined },
	canPublish: true,
	customersById: new Map(),
	lookupAnswers: new Map(),
}));

const { composer, create, update, schedule, push, toastSuccess, toastError, lookups } = vi.hoisted(() => ({
	composer: vi.fn<(props: MerchantBroadcastComposerProps) => void>(),
	create: vi.fn<(input: object) => Promise<{ readonly data: BroadcastResponse }>>(),
	update: vi.fn<(input: object) => Promise<{ readonly data: BroadcastResponse }>>(),
	schedule: vi.fn<(input: object) => Promise<{ readonly data: BroadcastResponse }>>(),
	push: vi.fn<(href: string, options: object) => void>(),
	toastSuccess: vi.fn<(message: object) => void>(),
	toastError: vi.fn<(message: object) => void>(),
	lookups: vi.fn<(input: { readonly ids: readonly string[] }) => void>(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: { context: { useQuery: (): object => ({ data: state.timeZone === undefined ? undefined : { data: { tenant: { timeZone: state.timeZone } } } }) } },
			tenantNotifications: {
				broadcastAllowance: { useQuery: (): object => ({ data: state.allowance === undefined ? undefined : { data: state.allowance } }) },
				broadcast: { useQuery: (): QueryStub<BroadcastResponse> => state.broadcast },
				broadcastCustomers: {
					useQuery: (input: { readonly ids: readonly string[] }): object => {
						lookups(input);
						// Like the query cache, the same request answers with the same object, render after render.
						const key = input.ids.join(",");
						const cached = state.lookupAnswers.get(key);
						if (cached !== undefined) {
							return cached;
						}
						const answer = { data: { data: input.ids.flatMap((id) => [state.customersById.get(id)].filter((customer) => customer !== undefined)) } };
						state.lookupAnswers.set(key, answer);
						return answer;
					},
				},
				createBroadcast: { useMutation: (): object => ({ mutateAsync: create }) },
				updateBroadcast: { useMutation: (): object => ({ mutateAsync: update }) },
				scheduleBroadcast: { useMutation: (): object => ({ mutateAsync: schedule }) },
			},
		},
	}),
}));
vi.mock("@workspace/client/lib/contexts/authorization", () => ({ useAbility: (): object => ({ can: (): boolean => state.canPublish }) }));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, success: toastSuccess, error: toastError } };
});
// The gate and the composer have their own suites: here the gate lets its page through, the composer is a probe.
vi.mock("@/contexts/tenancy", () => ({ MerchantCapabilityGate: ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => <>{children}</> }));
vi.mock("@/contexts/notifications/components/merchant-broadcast-composer", () => ({
	MerchantBroadcastComposer: (props: MerchantBroadcastComposerProps): React.JSX.Element => {
		composer(props);
		return <div>composer{props.cancel}</div>;
	},
}));
vi.mock("@/components/loading/merchant-page-skeletons", () => ({ MerchantRewardEditorPageSkeleton: (): React.JSX.Element => <p>editor skeleton</p> }));

const DRAFT: BroadcastDraftInput = BroadcastDraftSchema.parse({
	title: SAVED.title,
	body: SAVED.body,
	audience: SAVED.audience,
	channels: SAVED.channels,
	category: SAVED.category,
	sendMode: SAVED.sendMode,
	sendAt: null,
	localSendAt: null,
});

let queryClient: QueryClient;

function renderPage(page: React.JSX.Element): void {
	queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={queryClient}>
			<UiKitTestProviders>{page}</UiKitTestProviders>
		</QueryClientProvider>,
	);
}

function composerProps(): MerchantBroadcastComposerProps {
	const [props] = composer.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("the composer was not rendered");
	}
	return props;
}

/** Runs the composer's save as a press of one of its buttons would, and lets every step settle. */
async function saveAs(intent: "draft" | "send"): Promise<void> {
	await act(async (): Promise<void> => {
		composerProps().onSave(DRAFT, intent);
		await Promise.resolve();
	});
	await waitFor((): void => {
		expect(composerProps().isSaving).toBe(false);
	});
}

beforeEach((): void => {
	state.timeZone = "Asia/Kuala_Lumpur";
	state.allowance = undefined;
	state.broadcast = { data: { data: broadcastFixture() } };
	state.canPublish = true;
	state.customersById = new Map();
	state.lookupAnswers.clear();
	create.mockResolvedValue({ data: SAVED });
	update.mockResolvedValue({ data: SAVED });
	schedule.mockResolvedValue({ data: { ...SAVED, status: "SCHEDULED" } });
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("sendBlockedReasonOf", () => {
	it("lets a store send while it is under its weekly limit, or before the allowance is known", () => {
		expect(sendBlockedReasonOf(undefined)).toBeNull();
		expect(sendBlockedReasonOf({ used: 2, limit: 3, broadcastingEnabled: true })).toBeNull();
	});

	it("explains a reached limit and a switched-off store", () => {
		expect(sendBlockedReasonOf({ used: 3, limit: 3, broadcastingEnabled: true })).toBe("You've sent 3 broadcasts this week. Save it as a draft and send it from Monday.");
		expect(sendBlockedReasonOf({ used: 0, limit: 3, broadcastingEnabled: false })).toBe("Broadcasting is switched off for your store. Save it as a draft.");
	});
});

describe("MerchantNewBroadcastPageView", () => {
	it("waits for the store's time zone before opening an empty composer", () => {
		state.timeZone = undefined;
		renderPage(<MerchantNewBroadcastPageView tenantSlug={TENANT} />);

		expect(screen.getByText("editor skeleton")).toBeTruthy();
		expect(composer).not.toHaveBeenCalled();
	});

	it("opens an empty composer in the store's zone, with the send rights and this week's allowance", () => {
		state.allowance = { used: 3, limit: 3, broadcastingEnabled: true };
		state.canPublish = false;
		renderPage(<MerchantNewBroadcastPageView tenantSlug={TENANT} />);

		const props = composerProps();
		expect(props).toMatchObject({ tenantSlug: TENANT, storeTimeZone: "Asia/Kuala_Lumpur", initialCustomers: [], canSend: false, isSaving: false });
		expect(props.initialValues.customerIds).toEqual([]);
		expect(props.sendBlockedReason).toContain("You've sent 3 broadcasts this week");
		expect(screen.getByRole("link", { name: "Cancel" }).getAttribute("href")).toBe(tenantRoutes(TENANT).broadcasts.list);
	});

	it("saves a new draft, refreshes the list and allowance, and opens its page", async () => {
		renderPage(<MerchantNewBroadcastPageView tenantSlug={TENANT} />);
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");

		await saveAs("draft");

		expect(create).toHaveBeenCalledWith({ tenantSlug: TENANT, ...DRAFT });
		expect(schedule).not.toHaveBeenCalled();
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Draft saved", description: "Nothing goes out until you send it." });
		const defs = apiRouter.tenantNotifications;
		expect(invalidate).toHaveBeenCalledWith({ queryKey: defs.broadcasts.scopeKey({ tenantSlug: TENANT }) });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: defs.broadcastAllowance.scopeKey({ tenantSlug: TENANT }) });
		expect(queryClient.getQueryData(defs.broadcast.queryKey({ tenantSlug: TENANT, broadcastId: SAVED.id }))).toEqual({ data: SAVED });
		expect(push).toHaveBeenCalledWith(tenantRoutes(TENANT).broadcasts.detail(SAVED.id), { scroll: false });
	});

	it("schedules a sent broadcast after saving it", async () => {
		renderPage(<MerchantNewBroadcastPageView tenantSlug={TENANT} />);

		await saveAs("send");

		expect(schedule).toHaveBeenCalledWith({ tenantSlug: TENANT, broadcastId: SAVED.id });
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Broadcast scheduled", description: "You can follow its progress on its page." });
	});

	it("says a broadcast went for approval when the store's sends need one", async () => {
		schedule.mockResolvedValue({ data: { ...SAVED, status: "PENDING_APPROVAL" } });
		renderPage(<MerchantNewBroadcastPageView tenantSlug={TENANT} />);

		await saveAs("send");

		expect(toastSuccess).toHaveBeenCalledWith({ title: "Sent for approval", description: "You can follow its progress on its page." });
	});

	it("shows the API's reason when a draft cannot be saved, and stays on the composer", async () => {
		create.mockRejectedValue(new ApiError({ message: "Title too long", error: "VALIDATION_ERROR", statusCode: 400 }));
		renderPage(<MerchantNewBroadcastPageView tenantSlug={TENANT} />);

		await saveAs("draft");

		expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Draft not saved" }));
		expect(push).not.toHaveBeenCalled();
	});

	it("asks to retry when the save fails with no error to explain it", async () => {
		create.mockRejectedValue(z.custom<Error>(() => true).parse("offline"));
		renderPage(<MerchantNewBroadcastPageView tenantSlug={TENANT} />);

		await saveAs("draft");

		expect(toastError).toHaveBeenCalledWith({ title: "Draft not saved", description: "Check your connection and try again." });
	});

	it("asks to retry when sending fails on the server's side", async () => {
		schedule.mockRejectedValue(new ApiError({ message: "Internal", error: "INTERNAL", statusCode: 500 }));
		renderPage(<MerchantNewBroadcastPageView tenantSlug={TENANT} />);

		await saveAs("send");

		expect(toastError).toHaveBeenCalledWith({ title: "Broadcast not sent", description: "Check your connection and try again." });
	});

	it("marks the composer busy with the intent being saved", () => {
		create.mockReturnValue(new Promise((): void => undefined));
		renderPage(<MerchantNewBroadcastPageView tenantSlug={TENANT} />);

		act((): void => {
			composerProps().onSave(DRAFT, "send");
		});

		expect(composerProps()).toMatchObject({ isSaving: true, savingIntent: "send" });
	});
});

describe("MerchantEditBroadcastPageView", () => {
	it("updates the draft it edits", async () => {
		renderPage(<MerchantEditBroadcastPageView tenantSlug={TENANT} broadcastId={SAVED.id} />);

		await saveAs("draft");

		expect(update).toHaveBeenCalledWith({ tenantSlug: TENANT, broadcastId: broadcastFixture().id, ...DRAFT });
		expect(create).not.toHaveBeenCalled();
		expect(screen.getByRole("link", { name: "Cancel" }).getAttribute("href")).toBe(tenantRoutes(TENANT).broadcasts.detail(broadcastFixture().id));
	});

	it("waits for the broadcast and the store's zone", () => {
		state.broadcast = { data: undefined };
		renderPage(<MerchantEditBroadcastPageView tenantSlug={TENANT} broadcastId={SAVED.id} />);

		expect(screen.getByText("editor skeleton")).toBeTruthy();
	});

	it("explains a broadcast that could not be loaded, with the way back to the list", () => {
		state.broadcast = { data: undefined, isError: true, error: new ApiError({ message: "Not found", error: "NOT_FOUND", statusCode: 404 }) };
		renderPage(<MerchantEditBroadcastPageView tenantSlug={TENANT} broadcastId={SAVED.id} />);

		expect(screen.getByRole("link", { name: "All broadcasts" }).getAttribute("href")).toBe(tenantRoutes(TENANT).broadcasts.list);
	});

	it("refuses to edit a broadcast that is no longer a draft, linking to its page", () => {
		state.broadcast = { data: { data: broadcastFixture({ status: "SENDING" }) } };
		renderPage(<MerchantEditBroadcastPageView tenantSlug={TENANT} broadcastId={SAVED.id} />);

		expect(screen.getByRole("alert").textContent).toBe("Only a draft can be changed. This one is already on its way, or finished.");
		expect(screen.getByRole("link", { name: "View broadcast" }).getAttribute("href")).toBe(tenantRoutes(TENANT).broadcasts.detail(broadcastFixture().id));
		expect(composer).not.toHaveBeenCalled();
	});

	it("names every picked customer, looked up a page at a time", async () => {
		const ids = Array.from({ length: LIST_MAX_LIMIT + 1 }, (_unused, index): string => `0193f2c4-0000-7000-8000-${String(index).padStart(12, "0")}`);
		const [firstId] = ids;
		const lastId = ids.at(-1);
		state.customersById = new Map(
			[firstId, lastId].flatMap((id) => (id === undefined ? [] : [[id, { userId: id, fullName: `Customer ${id.slice(-3)}`, maskedEmail: "c***@example.com" }]])),
		);
		state.broadcast = {
			data: { data: broadcastFixture({ audience: { kind: "tenant-customers", claimedWithinDays: 60, redeemed: "any", locationId: null, customerIds: ids } }) },
		};
		renderPage(<MerchantEditBroadcastPageView tenantSlug={TENANT} broadcastId={SAVED.id} />);

		expect(lookups.mock.calls.map(([input]) => input.ids.length)).toEqual(expect.arrayContaining([LIST_MAX_LIMIT, 1]));
		await waitFor((): void => {
			expect(composerProps().initialCustomers.map((customer) => customer.userId)).toEqual([firstId, lastId]);
		});
		expect(composerProps().initialCustomers.every((customer) => customer.detail === "" && customer.unavailableReason === null)).toBe(true);
	});

	it("names no picked customer while their lookup is still loading", () => {
		const id = "0193f2c4-0000-7000-8000-000000000001";
		state.lookupAnswers.set(id, { data: undefined });
		state.broadcast = {
			data: { data: broadcastFixture({ audience: { kind: "tenant-customers", claimedWithinDays: 60, redeemed: "any", locationId: null, customerIds: [id] } }) },
		};
		renderPage(<MerchantEditBroadcastPageView tenantSlug={TENANT} broadcastId={SAVED.id} />);

		expect(composerProps().initialCustomers).toEqual([]);
	});
});

describe("BroadcastUnavailable", () => {
	it("states the reason as an alert", () => {
		render(<BroadcastUnavailable tenantSlug={TENANT} message="Gone." />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { name: "This broadcast can't be opened here" })).toBeTruthy();
		expect(screen.getByRole("alert").textContent).toBe("Gone.");
	});
});
