// @vitest-environment jsdom
// Writing and acting on a platform notice: the new and edit pages save a draft or send it (create or update, then
// schedule — or send for approval), each outcome in a toast, then open the notice's page; a notice past its draft
// cannot be edited. On the notice's page, sending, approving and cancelling each say how it went. (The composer is a
// probe: it has its own suite; platform-broadcast-pages.test.tsx covers the detail page's reading.)
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import type { BroadcastSaveIntent } from "@workspace/client/lib/features/broadcasts/broadcast-composer-form";
import { BroadcastDraftSchema, epochMs, PERMISSION, type BroadcastDraftInput, type BroadcastResponse, type CapabilitySlug } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ROUTES } from "@/lib/routes";

import { EditPlatformBroadcastView, NewPlatformBroadcastView, PlatformBroadcastDetailView } from "../platform-broadcast-pages";

interface MutationOptions {
	readonly onSuccess: (response: { readonly data: BroadcastResponse }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

/** Something thrown that is not an Error (a bare string from a misbehaving layer). */
interface ThrownValue {
	readonly thrown: string;
}

/** How a mutation ends: answered with this broadcast, refused with this error, or rejected with a bare value. */
type Outcome = BroadcastResponse | Error | ThrownValue;

function isThrownValue(outcome: Outcome): outcome is ThrownValue {
	return "thrown" in outcome;
}

const { push, toastSuccess, toastError, calls } = vi.hoisted(() => ({
	push: vi.fn<(href: string) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	calls: vi.fn<(mutation: string, input: object) => void>(),
}));

const ID = "0193f2c4-0000-7000-8000-0000000000b1";
const NOW = Date.UTC(2026, 10, 1, 0, 0);

function broadcast(overrides: Partial<BroadcastResponse> = {}): BroadcastResponse {
	return {
		id: ID,
		tenantId: null,
		status: "DRAFT",
		title: "Maintenance",
		body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Planned maintenance on Sunday." }] }] },
		audience: { kind: "platform-users", surfaces: ["CUSTOMER"], signedUpAfter: null, tenantStates: null },
		channels: ["IN_APP"],
		category: "PRODUCT",
		sendMode: "INSTANT",
		sendAt: epochMs(NOW),
		localSendAt: null,
		audienceCount: null,
		authorUserId: "0193f2c4-0000-7000-8000-0000000000d1",
		approverUserId: null,
		sendingStartedAt: null,
		completedAt: null,
		cancelledAt: null,
		pausedAt: null,
		pauseReason: null,
		results: [],
		openReports: 0,
		createdAt: epochMs(NOW),
		updatedAt: epochMs(NOW),
		isDeleted: false,
		deletedAt: null,
		...overrides,
	};
}

/** What each mutation answers in the current test, by name. */
let outcomes: Record<string, Outcome>;
let held: BroadcastResponse | undefined;

function settled(name: string, input: object): Promise<{ readonly data: BroadcastResponse }> {
	calls(name, input);
	const outcome = outcomes[name] ?? broadcast();
	if (isThrownValue(outcome)) {
		// A bare-value rejection, as the other non-Error failure tests in this app make one.
		return vi.fn<() => Promise<{ readonly data: BroadcastResponse }>>().mockRejectedValue(outcome.thrown)();
	}
	return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve({ data: outcome });
}

function mutationFor(name: string): { readonly useMutation: (options?: MutationOptions) => object } {
	return {
		useMutation: (options?: MutationOptions): object => ({
			isPending: false,
			mutateAsync: (input: object): Promise<{ readonly data: BroadcastResponse }> => settled(name, input),
			mutate: (input: object): void => {
				calls(name, input);
				const outcome = outcomes[name] ?? broadcast();
				if (isThrownValue(outcome)) {
					options?.onError(new Error(outcome.thrown));
				} else if (outcome instanceof Error) {
					options?.onError(outcome);
				} else {
					void options?.onSuccess({ data: outcome });
				}
			},
		}),
	};
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			notificationsAdmin: {
				broadcast: { useQuery: (): object => ({ data: held === undefined ? undefined : { data: held } }) },
				createBroadcast: mutationFor("create"),
				updateBroadcast: mutationFor("update"),
				scheduleBroadcast: mutationFor("schedule"),
				approveBroadcast: mutationFor("approve"),
				cancelBroadcast: mutationFor("cancel"),
			},
		},
	}),
}));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: toastSuccess, error: toastError, info: vi.fn(), warning: vi.fn() },
}));

const DRAFT: BroadcastDraftInput = BroadcastDraftSchema.parse({
	title: "Maintenance",
	body: broadcast().body,
	audience: broadcast().audience,
	channels: ["IN_APP"],
	category: "PRODUCT",
	sendMode: "INSTANT",
	sendAt: null,
	localSendAt: null,
});

function ComposerProbe({
	canSend,
	onSave,
	cancel,
}: {
	readonly canSend: boolean;
	readonly onSave: (draft: BroadcastDraftInput, intent: BroadcastSaveIntent) => void;
	readonly cancel: React.ReactNode;
}): React.JSX.Element {
	const saveDraft = React.useCallback((): void => {
		onSave(DRAFT, "draft");
	}, [onSave]);
	const send = React.useCallback((): void => {
		onSave(DRAFT, "send");
	}, [onSave]);
	return (
		<div>
			<button type="button" onClick={saveDraft}>
				Save draft
			</button>
			{canSend ? (
				<button type="button" onClick={send}>
					Send it
				</button>
			) : null}
			{cancel}
		</div>
	);
}

vi.mock("@/contexts/notifications/components/platform-broadcast-composer", () => ({ PlatformBroadcastComposer: ComposerProbe }));

const ALL_GRANTS: readonly CapabilitySlug[] = [PERMISSION.BROADCAST.UPDATE, PERMISSION.BROADCAST.PUBLISH, PERMISSION.BROADCAST.APPROVE, PERMISSION.BROADCAST.DELETE];

function renderWith(node: React.ReactNode, grants: readonly CapabilitySlug[] = ALL_GRANTS): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={grants} namespace="platform">
				{node}
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

async function press(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	outcomes = {};
	held = broadcast();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("NewPlatformBroadcastView", () => {
	it("saves a new draft, then opens its page", async () => {
		renderWith(<NewPlatformBroadcastView />);

		await press("Save draft");

		expect(calls).toHaveBeenCalledWith("create", DRAFT);
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Draft saved", description: "Nothing goes out until you send it." });
		});
		expect(push).toHaveBeenCalledWith(ROUTES.emails.broadcast(ID), { scroll: false });
	});

	it("sends a new notice, which waits for approval when it reaches everyone", async () => {
		outcomes = { schedule: broadcast({ status: "PENDING_APPROVAL" }) };
		renderWith(<NewPlatformBroadcastView />);

		await press("Send it");

		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith(expect.objectContaining({ title: "Sent for approval" }));
		});
		expect(calls).toHaveBeenCalledWith("schedule", { broadcastId: ID });
	});

	it("says why a save or a send failed", async () => {
		outcomes = { create: new ApiError({ message: "bad", error: "VALIDATION_ERROR", statusCode: 400 }) };
		renderWith(<NewPlatformBroadcastView />);

		await press("Save draft");
		await vi.waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Draft not saved" }));
		});
		await press("Send it");
		await vi.waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Broadcast not sent" }));
		});
	});

	it("still says the draft was not saved when the failure is not an Error", async () => {
		outcomes = { create: { thrown: "socket closed" } };
		renderWith(<NewPlatformBroadcastView />);

		await press("Save draft");

		await vi.waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Draft not saved" }));
		});
		expect(push).not.toHaveBeenCalled();
	});

	it("offers only drafts to someone who may not send", () => {
		renderWith(<NewPlatformBroadcastView />, [PERMISSION.BROADCAST.UPDATE]);

		expect(screen.queryByRole("button", { name: "Send it" })).toBeNull();
		expect(screen.getByRole("link", { name: "Cancel" }).getAttribute("href")).toBe(ROUTES.emails.broadcasts);
	});
});

describe("EditPlatformBroadcastView", () => {
	it("waits for the draft, then saves it in place and schedules it", async () => {
		held = undefined;
		renderWith(<EditPlatformBroadcastView broadcastId={ID} />);
		expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
		cleanup();

		held = broadcast();
		outcomes = { schedule: broadcast({ status: "SCHEDULED" }) };
		renderWith(<EditPlatformBroadcastView broadcastId={ID} />);
		await press("Send it");

		expect(calls).toHaveBeenCalledWith("update", { broadcastId: ID, ...DRAFT });
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith(expect.objectContaining({ title: "Broadcast scheduled" }));
		});
	});

	it("sends a notice past its draft to its page instead", () => {
		held = broadcast({ status: "SENT" });
		renderWith(<EditPlatformBroadcastView broadcastId={ID} />);

		expect(screen.getByText("Only a draft can be edited. This one is past that.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Open the broadcast" }).getAttribute("href")).toBe(ROUTES.emails.broadcast(ID));
	});
});

describe("PlatformBroadcastDetailView actions", () => {
	it("schedules a timed draft, saying whether it was scheduled or sent for approval", async () => {
		renderWith(<PlatformBroadcastDetailView broadcastId={ID} />);
		await press("Schedule");
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Broadcast scheduled" });
		});

		outcomes = { schedule: broadcast({ status: "PENDING_APPROVAL" }) };
		await press("Schedule");
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Sent for approval" });
		});
	});

	it("approves and cancels a notice waiting for approval, and says when either is refused", async () => {
		held = broadcast({ status: "PENDING_APPROVAL", pauseReason: "Waiting for a second person" });
		renderWith(<PlatformBroadcastDetailView broadcastId={ID} />);
		expect(screen.getByText("Waiting for a second person")).toBeTruthy();

		await press("Approve");
		await press("Cancel broadcast");
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Approved", description: "It goes out at its time." });
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Cancelled", description: "No one else receives it." });
		});

		const refused = new ApiError({ message: "no", error: "FORBIDDEN", statusCode: 403 });
		outcomes = { approve: refused, cancel: refused, schedule: refused };
		await press("Approve");
		await press("Cancel broadcast");
		await vi.waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not approve the broadcast" }));
			expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not cancel the broadcast" }));
		});
	});

	it("says when a send was refused, and draws a placeholder while the notice loads", async () => {
		outcomes = { schedule: new ApiError({ message: "no", error: "FORBIDDEN", statusCode: 403 }) };
		renderWith(<PlatformBroadcastDetailView broadcastId={ID} />);
		await press("Schedule");
		await vi.waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Broadcast not sent" }));
		});
		cleanup();

		held = undefined;
		renderWith(<PlatformBroadcastDetailView broadcastId={ID} />);
		expect(screen.queryByRole("heading")).toBeNull();
	});
});
