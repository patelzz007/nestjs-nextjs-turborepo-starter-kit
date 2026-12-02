// Every reducer, effect and label switch ends in `assertNever`: the types make the default arm unreachable, so
// the only way to reach it is a value from outside the types (a stale persisted action, a corrupt payload). Each
// case builds one with `z.custom` (no cast) and proves the switch refuses it loudly instead of returning nothing.
import type { RewardType } from "@workspace/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { ApiFailure } from "../api/api-request";
import { formatRewardOffer, rewardTypeLabel } from "../contexts/rewards/reward-offer";
import { classifySessionFailure } from "../contexts/identity/session/session-check";
import type { AuthAction } from "../features/auth/actions";
import { createAuthQueryCacheEffect, createAuthTabSyncEffect, type AuthBroadcaster, type AuthQueryCache } from "../features/auth/effects";
import { authReducer } from "../features/auth/reducer";
import type { AuthSessionState } from "../features/auth/state";
import type { CommandPaletteAction } from "../features/command-palette/actions";
import { commandPaletteReducer } from "../features/command-palette/reducer";
import type { CommandPaletteState } from "../features/command-palette/state";
import type { SidebarAction } from "../features/sidebar/actions";
import { sidebarReducer } from "../features/sidebar/reducer";
import type { SidebarState } from "../features/sidebar/state";
import type { UiPreferencesAction } from "../features/ui-preferences/actions";
import { uiPreferencesReducer } from "../features/ui-preferences/reducer";
import type { UiPreferencesState } from "../features/ui-preferences/state";
import type { FeatureEffectContext } from "../state/feature-store";

const UNKNOWN = { type: "[ Unknown ] Not An Action" };

const unknownAuthAction = z.custom<AuthAction>(() => true).parse(UNKNOWN);
const anyAuthState = z.custom<AuthSessionState>(() => true).parse({});

const NO_CACHE: AuthQueryCache = {
	readProfileId: () => null,
	seedProfile: () => undefined,
	seedSessionPermissions: () => undefined,
	dropSessionPermissions: () => undefined,
	clear: () => undefined,
};
const NO_BROADCAST: AuthBroadcaster = { post: () => undefined };

describe("exhaustiveness guards", () => {
	it("refuses an action no reducer knows", () => {
		expect(() => authReducer(anyAuthState, unknownAuthAction)).toThrow("auth action");
		expect(() => commandPaletteReducer(z.custom<CommandPaletteState>(() => true).parse({}), z.custom<CommandPaletteAction>(() => true).parse(UNKNOWN))).toThrow(
			"command palette action",
		);
		expect(() => sidebarReducer(z.custom<SidebarState>(() => true).parse({}), z.custom<SidebarAction>(() => true).parse(UNKNOWN))).toThrow("sidebar action");
		expect(() => uiPreferencesReducer(z.custom<UiPreferencesState>(() => true).parse({}), z.custom<UiPreferencesAction>(() => true).parse(UNKNOWN))).toThrow(
			"UI preferences action",
		);
	});

	it("refuses an action no auth effect knows", () => {
		const context = z.custom<FeatureEffectContext<AuthSessionState, AuthAction>>(() => true).parse({});
		expect(() => {
			createAuthQueryCacheEffect(NO_CACHE)(unknownAuthAction, context);
		}).toThrow("auth action");
		expect(() => {
			createAuthTabSyncEffect(NO_BROADCAST)(unknownAuthAction, context);
		}).toThrow("auth action");
	});

	it("refuses an API failure kind the session check doesn't know", () => {
		expect(() => classifySessionFailure(z.custom<ApiFailure>(() => true).parse({ kind: "teleported" }))).toThrow("API failure kind");
	});

	it("refuses a reward type the platform doesn't offer", () => {
		const unknownType = z.custom<RewardType>(() => true).parse("MYSTERY");
		expect(() => formatRewardOffer(unknownType, 1)).toThrow("reward type");
		expect(() => rewardTypeLabel(unknownType)).toThrow("reward type");
	});
});
