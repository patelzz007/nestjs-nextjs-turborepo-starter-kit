import { describe, expect, it } from "vitest";

import { InvalidLocationsError, ScopeEscalationError, StoreOutOfScopeError } from "../../errors/tenants.errors";
import { LocationScope } from "../location-scope.value-object";

const ALL = LocationScope.allLocations();
const KLCC = "loc-klcc";
const BANGSAR = "loc-bangsar";

describe("LocationScope", () => {
	it("builds a scope from a request: ALL_LOCATIONS ignores ids, SELECTED keeps exactly the listed stores", () => {
		expect(LocationScope.of("ALL_LOCATIONS", [KLCC]).coversAllLocations).toBe(true);
		expect(LocationScope.of("SELECTED", [KLCC]).locationIds).toEqual([KLCC]);
	});

	it("fails closed from stored rows: only ALL_LOCATIONS rows without any SELECTED row grant every store", () => {
		expect(LocationScope.fromRows([{ scopeType: "ALL_LOCATIONS", locationId: null }]).coversAllLocations).toBe(true);
		expect(
			LocationScope.fromRows([
				{ scopeType: "ALL_LOCATIONS", locationId: null },
				{ scopeType: "SELECTED", locationId: KLCC },
			]).locationIds,
		).toEqual([KLCC]);
		expect(LocationScope.fromRows([]).locationIds).toEqual([]);
		expect(LocationScope.fromRows([{ scopeType: "SELECTED", locationId: null }]).locationIds).toEqual([]);
	});

	it("covers every store, or only its own", () => {
		const selected = LocationScope.selected([KLCC]);
		expect(ALL.covers(BANGSAR)).toBe(true);
		expect(selected.covers(KLCC)).toBe(true);
		expect(selected.covers(BANGSAR)).toBe(false);
		expect((): void => {
			selected.assertCovers(KLCC);
		}).not.toThrow();
		expect((): void => {
			selected.assertCovers(BANGSAR);
		}).toThrow(StoreOutOfScopeError);
	});

	it("lets an all-stores manager grant anything, and a selected one only stores it holds", () => {
		const own = LocationScope.selected([KLCC, BANGSAR]);
		expect((): void => {
			ALL.assertCanGrant(ALL);
		}).not.toThrow();
		expect((): void => {
			own.assertCanGrant(LocationScope.selected([KLCC]));
		}).not.toThrow();
		expect((): void => {
			own.assertCanGrant(ALL);
		}).toThrow(ScopeEscalationError);
		expect((): void => {
			own.assertCanGrant(LocationScope.selected(["loc-other"]));
		}).toThrow(ScopeEscalationError);
	});

	it("requires every selected store to be active", () => {
		expect((): void => {
			ALL.assertAllActive(0);
		}).not.toThrow();
		expect((): void => {
			LocationScope.selected([KLCC, BANGSAR]).assertAllActive(2);
		}).not.toThrow();
		expect((): void => {
			LocationScope.selected([KLCC, BANGSAR]).assertAllActive(1);
		}).toThrow(InvalidLocationsError);
	});

	it("stores as one all-stores row or one row per store, drops a store, and compares by content", () => {
		const both = LocationScope.selected([KLCC, BANGSAR]);
		expect(ALL.toRows()).toEqual([{ scopeType: "ALL_LOCATIONS", locationId: null }]);
		expect(both.toRows()).toEqual([
			{ scopeType: "SELECTED", locationId: KLCC },
			{ scopeType: "SELECTED", locationId: BANGSAR },
		]);
		expect(both.without(KLCC).locationIds).toEqual([BANGSAR]);
		expect(both.equals(LocationScope.selected([BANGSAR, KLCC]))).toBe(true);
		expect(both.equals(LocationScope.selected([KLCC]))).toBe(false);
		expect(both.equals(ALL)).toBe(false);
		expect(LocationScope.selected([KLCC]).equals(LocationScope.selected([BANGSAR]))).toBe(false);
	});
});
