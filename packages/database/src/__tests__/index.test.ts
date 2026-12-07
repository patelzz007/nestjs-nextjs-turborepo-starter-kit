import { describe, expect, it } from "vitest";

import * as database from "../index";

describe("the package entry", () => {
	it("exports the RLS context builder, the session variables, the pool and the fail-closed error", () => {
		expect(database.defineRlsContext).toBeTypeOf("function");
		expect(database.rlsSessionVariables).toBeTypeOf("function");
		expect(database.RlsPool).toBeTypeOf("function");
		expect(database.stampCheckout).toBeTypeOf("function");
		expect(new database.MissingTenantContextError()).toBeInstanceOf(Error);
		expect(database.DATABASE_CONNECT_TIMEOUT_MS).toBeGreaterThan(0);
	});
});
