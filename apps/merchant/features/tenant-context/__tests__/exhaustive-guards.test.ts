// The tenant context's reducer and cookie effect end in `assertNever`: the types make the default arm unreachable,
// so only a value from outside the types (a stale action) reaches it. `z.custom` builds one without a cast, and
// each switch must refuse it loudly instead of returning nothing.
import type { FeatureEffectContext } from "@workspace/client/lib/state/feature-store";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { TenantContextAction } from "../actions";
import { createLocationCookieEffect } from "../effects";
import { tenantContextReducer } from "../reducer";
import type { TenantContextState } from "../state";

const unknownAction = z.custom<TenantContextAction>(() => true).parse({ type: "[ Unknown ] Not An Action" });
const anyState = z.custom<TenantContextState>(() => true).parse({});

describe("tenant context exhaustiveness guards", () => {
	it("refuses an action neither the reducer nor the cookie effect knows", () => {
		expect(() => tenantContextReducer(anyState, unknownAction)).toThrow("tenant context action");
		const effect = createLocationCookieEffect({ write: () => undefined, clear: () => undefined });
		const context = z.custom<FeatureEffectContext<TenantContextState, TenantContextAction>>(() => true).parse({});
		expect(() => {
			effect(unknownAction, context);
		}).toThrow("tenant context action");
	});
});
