// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { PERMISSION, PROMOTION_FORMAT_VERSION, type CapabilitySlug, type PromotionPreview } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PromotionImport } from "@/contexts/releases/components/promotion-import";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { configRevision, flagRevision, RELEASE_FIXTURE_NOW } from "@/testing/release-fixtures";

interface PreviewOptions {
	readonly onSuccess: (response: { readonly data: PromotionPreview }) => void;
	readonly onError: (error: Error) => void;
}

interface ImportOptions {
	readonly onSuccess: (response: { readonly data: { readonly number: number; readonly status: string } }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface PageState {
	preview: PromotionPreview | Error;
	imported: { readonly number: number; readonly status: string } | Error;
	readonly previews: object[];
	readonly imports: object[];
}

const state = vi.hoisted((): PageState => ({ preview: new Error("unset"), imported: new Error("unset"), previews: [], imports: [] }));
const { push } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			featureFlags: {
				environment: { useQuery: (): object => ({ data: undefined }) },
				promotionPreview: {
					useMutation: (options: PreviewOptions): object => ({
						isPending: false,
						mutate: (input: object): void => {
							state.previews.push(input);
							if (state.preview instanceof Error) {
								options.onError(state.preview);
								return;
							}
							options.onSuccess({ data: state.preview });
						},
					}),
				},
				promotionImport: {
					useMutation: (options: ImportOptions): object => ({
						isPending: false,
						mutateAsync: async (input: object): Promise<void> => {
							state.imports.push(input);
							if (state.imported instanceof Error) {
								options.onError(state.imported);
								throw state.imported;
							}
							await options.onSuccess({ data: state.imported });
						},
					}),
				},
			},
		},
	}),
}));

/** An exported file of the customer tiers flag's rules, from staging. */
function flagFile(): object {
	const { content } = flagRevision();
	return {
		kind: "FLAG",
		key: "customer-tiers",
		content,
		formatVersion: PROMOTION_FORMAT_VERSION,
		environment: "staging",
		exportedAt: RELEASE_FIXTURE_NOW,
		revision: 7,
		groups: [],
		listedGroupKeys: [],
	};
}

/** The same for the claim button's config. */
function configFile(): object {
	return { ...flagFile(), kind: "CONFIG", key: "reward-claim-cta", content: configRevision().content };
}

function preview(fields: Partial<PromotionPreview> = {}): PromotionPreview {
	return {
		kind: "FLAG",
		key: "customer-tiers",
		from: "staging",
		to: "production",
		current: flagRevision(),
		incoming: flagRevision().content,
		identical: false,
		groups: [],
		missingListedGroups: [],
		needsApproval: false,
		...fields,
	};
}

const IMPORTERS: readonly CapabilitySlug[] = [PERMISSION.FEATURE_FLAG.UPDATE, PERMISSION.DYNAMIC_CONFIG.UPDATE];

function renderPage(capabilities: readonly CapabilitySlug[] = IMPORTERS): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={capabilities} namespace="platform">
				<PromotionImport />
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

function pasteText(text: string): void {
	fireEvent.change(screen.getByLabelText("Or paste it"), { target: { value: text } });
	fireEvent.click(screen.getByRole("button", { name: "Compare with this environment" }));
}

function paste(file: object): void {
	pasteText(JSON.stringify(file));
}

async function importWith(label: string, reason: string): Promise<void> {
	fireEvent.change(screen.getByLabelText(label), { target: { value: reason } });
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name: "Import the rules" }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	state.preview = preview();
	state.imported = { number: 8, status: "LIVE" };
	state.previews.length = 0;
	state.imports.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("PromotionImport", () => {
	installJsdomUiShims();

	it("compares nothing until something is pasted", () => {
		renderPage();

		expect(screen.getByRole("button", { name: "Compare with this environment" }).hasAttribute("disabled")).toBe(true);
	});

	it("says when the pasted text isn't JSON, or isn't an exported file", () => {
		renderPage();

		pasteText("{ not json");
		expect(screen.getByText("This isn't JSON: paste the whole exported file.")).toBeTruthy();

		paste({ kind: "FLAG" });
		expect(screen.getByText(/✖/u)).toBeTruthy();
		expect(state.previews).toEqual([]);
	});

	it("compares a flag's rules with this environment, then imports them and opens the flag", async () => {
		state.preview = preview({
			groups: [
				{ key: "staff", change: "NEW" },
				{ key: "beta", change: "CHANGED" },
				{ key: "ops", change: "SAME" },
				{ key: "vip", change: "LISTED_HERE" },
			],
		});
		renderPage();

		paste(flagFile());
		expect(screen.getByText("Feature flag customer-tiers")).toBeTruthy();
		expect(screen.getByText(/Revision 7 from staging, exported .*, into production\./u)).toBeTruthy();
		expect(screen.getByText("Here now: revision 3")).toBeTruthy();
		expect(screen.getByText("Will be created")).toBeTruthy();
		expect(screen.getByText("Its conditions will change")).toBeTruthy();
		expect(screen.getByText("Already the same here")).toBeTruthy();
		expect(screen.getByText("A listed group here: left as it is")).toBeTruthy();
		await importWith("Why import them", "Tested in staging for a week");

		await waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.releases.flag("customer-tiers"));
		});
		expect(state.imports).toMatchObject([{ file: { kind: "FLAG", key: "customer-tiers", revision: 7 }, reason: "Tested in staging for a week" }]);
	});

	it("imports a config's rules for approval here, then opens the config", async () => {
		state.preview = preview({ kind: "CONFIG", key: "reward-claim-cta", current: null, incoming: configRevision().content, needsApproval: true });
		state.imported = { number: 2, status: "PENDING" };
		renderPage();

		paste(configFile());
		expect(screen.getByText("Dynamic config reward-claim-cta")).toBeTruthy();
		expect(screen.getByText("Here now: nothing (the code default)")).toBeTruthy();
		await importWith("Why import them (a second person approves it here)", "Ready for production");

		await waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.releases.config("reward-claim-cta"));
		});
	});

	it("says when there is nothing to import, or which listed groups must exist first", () => {
		state.preview = preview({ identical: true });
		renderPage();
		paste(flagFile());
		expect(screen.getByText("The rules here are already the same: there is nothing to import.")).toBeTruthy();
		cleanup();

		state.preview = preview({ missingListedGroups: ["beta-testers", "vip"] });
		renderPage();
		paste(flagFile());
		expect(screen.getByText("Create these listed groups here first: beta-testers, vip.")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Import the rules" })).toBeNull();
	});

	it("shows a reader the comparison without the import", () => {
		renderPage([PERMISSION.FEATURE_FLAG.UPDATE]);

		paste(flagFile());

		expect(screen.getByText("Feature flag customer-tiers")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Import the rules" })).toBeNull();
	});

	it("keeps the reason when the import is refused, and nothing shows when the comparison fails", async () => {
		state.imported = new ApiError({ message: "The rules changed meanwhile", error: "CONFLICT", statusCode: 409 });
		renderPage();
		paste(flagFile());
		await importWith("Why import them", "Tested in staging for a week");
		await waitFor((): void => {
			expect(state.imports).toHaveLength(1);
		});
		expect(push).not.toHaveBeenCalled();
		cleanup();

		state.preview = new ApiError({ message: "Bad file", error: "BAD_REQUEST", statusCode: 400 });
		renderPage();
		paste(flagFile());
		expect(screen.queryByText("Feature flag customer-tiers")).toBeNull();
	});

	it("compares an uploaded file", async () => {
		renderPage();

		const upload = new File([JSON.stringify(flagFile())], "customer-tiers.staging.r7.json", { type: "application/json" });
		fireEvent.change(screen.getByLabelText("Upload it"), { target: { files: [upload] } });

		await waitFor((): void => {
			expect(screen.getByText("Feature flag customer-tiers")).toBeTruthy();
		});
		fireEvent.change(screen.getByLabelText("Upload it"), { target: { files: [] } });
		fireEvent.change(screen.getByLabelText("Upload it"), { target: { files: null } });
		expect(state.previews).toHaveLength(1);
	});
});
