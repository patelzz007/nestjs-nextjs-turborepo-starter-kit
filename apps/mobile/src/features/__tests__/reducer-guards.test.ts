// Every store's reducer ends its switch in an exhaustiveness guard: the action types make the default arm unreachable,
// so only an action from outside the types (a newer dispatcher, a replayed old action) reaches it. `z.custom` builds
// one without a cast, and each reducer must refuse it loudly instead of returning a state nobody asked for.
import { z } from "zod";

import type { AppDrawerAction } from "../app-drawer/actions";
import { appDrawerReducer } from "../app-drawer/reducer";
import { INITIAL_APP_DRAWER_STATE } from "../app-drawer/state";
import type { PreferencesAction } from "../preferences/actions";
import { preferencesReducer } from "../preferences/reducer";
import { DEFAULT_PREFERENCES } from "../preferences/state";
import type { SessionAction } from "../session/actions";
import { sessionReducer } from "../session/reducer";
import { INITIAL_SESSION_STATE } from "../session/state";
import type { ToastAction } from "../toast/actions";
import { toastReducer } from "../toast/reducer";
import { INITIAL_TOAST_STATE } from "../toast/state";

const UNKNOWN = { type: "teleport" };

describe("store reducer exhaustiveness guards", () => {
	it("refuses an action no reducer knows", () => {
		expect(() => appDrawerReducer(INITIAL_APP_DRAWER_STATE, z.custom<AppDrawerAction>(() => true).parse(UNKNOWN))).toThrow('Unhandled app drawer action: {"type":"teleport"}');
		expect(() => preferencesReducer(DEFAULT_PREFERENCES, z.custom<PreferencesAction>(() => true).parse(UNKNOWN))).toThrow('Unhandled preferences action: {"type":"teleport"}');
		expect(() => sessionReducer(INITIAL_SESSION_STATE, z.custom<SessionAction>(() => true).parse(UNKNOWN))).toThrow('Unhandled session action: {"type":"teleport"}');
		expect(() => toastReducer(INITIAL_TOAST_STATE, z.custom<ToastAction>(() => true).parse(UNKNOWN))).toThrow('Unhandled toast action: {"type":"teleport"}');
	});
});
