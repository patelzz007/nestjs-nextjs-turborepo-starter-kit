import {
	CityListQuerySchema,
	CountryListQuerySchema,
	GeoAutocompleteQuerySchema,
	GeoExportQuerySchema,
	RegionListQuerySchema,
	StateListQuerySchema,
	SubregionListQuerySchema,
} from "@workspace/shared";
import { describe, expect, it, vi } from "vitest";

import { localAppCache } from "../../../../../../e2e/support/local-app-cache";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import { InMemoryGeographyRead } from "../../../application/__tests__/fakes/in-memory-geography-read";
import { CachedGeographyRead } from "../cached-geography-read";

const REGION_ID = 1;
const READER: ActorContext = {
	kind: "anonymous",
	tenantId: null,
	request: { requestId: "req-1", ip: "203.0.113.7", userAgent: null, deviceLabel: null, endpoint: "/api/v1/geo/regions/1" },
};

describe("CachedGeographyRead", () => {
	it("answers a repeated read from the cache, and reads again after invalidateAll", async () => {
		const source = new InMemoryGeographyRead();
		const getRegion = vi.spyOn(source, "getRegion");
		const cached = new CachedGeographyRead(source, localAppCache());
		const actor = READER;

		await cached.getRegion(actor, REGION_ID);
		await cached.getRegion(actor, REGION_ID);
		expect(getRegion).toHaveBeenCalledTimes(1);

		await cached.invalidateAll();
		await cached.getRegion(actor, REGION_ID);
		expect(getRegion).toHaveBeenCalledTimes(2);
	});

	it("caches the stats, the suggestions and each single row, and passes every other read through", async () => {
		const source = new InMemoryGeographyRead();
		const reads = [
			vi.spyOn(source, "stats"),
			vi.spyOn(source, "autocomplete"),
			vi.spyOn(source, "getSubregion"),
			vi.spyOn(source, "getCountry"),
			vi.spyOn(source, "getState"),
			vi.spyOn(source, "getCity"),
			vi.spyOn(source, "exportCities"),
			vi.spyOn(source, "cascadePreview"),
			vi.spyOn(source, "listRegions"),
			vi.spyOn(source, "listSubregions"),
			vi.spyOn(source, "listCountries"),
			vi.spyOn(source, "listStates"),
		];
		const cached = new CachedGeographyRead(source, localAppCache());
		const readEverything = async (): Promise<void> => {
			await cached.stats(READER);
			await cached.autocomplete(READER, GeoAutocompleteQuerySchema.parse({ q: "asia" }));
			await cached.getSubregion(READER, REGION_ID);
			await cached.getCountry(READER, REGION_ID);
			await cached.getState(READER, REGION_ID);
			await cached.getCity(READER, REGION_ID);
			await cached.exportCities(READER, GeoExportQuerySchema.parse({}));
			await cached.cascadePreview(READER, "region", REGION_ID, ["countries"]);
			await cached.listRegions(READER, RegionListQuerySchema.parse({}));
			await cached.listSubregions(READER, SubregionListQuerySchema.parse({}));
			await cached.listCountries(READER, CountryListQuerySchema.parse({}));
			await cached.listStates(READER, StateListQuerySchema.parse({}));
		};

		await readEverything();
		await readEverything();

		expect(reads.map((read) => read.mock.calls.length)).toStrictEqual([1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2]);
	});

	it("passes list reads straight through", async () => {
		const source = new InMemoryGeographyRead();
		const listCities = vi.spyOn(source, "listCities");
		const cached = new CachedGeographyRead(source, localAppCache());

		await cached.listCities(READER, CityListQuerySchema.parse({}));
		await cached.listCities(READER, CityListQuerySchema.parse({}));
		expect(listCities).toHaveBeenCalledTimes(2);
	});
});
