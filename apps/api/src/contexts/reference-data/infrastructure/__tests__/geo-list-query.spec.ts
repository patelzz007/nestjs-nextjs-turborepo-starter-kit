import { CityListQuerySchema, CountryListQuerySchema, RegionListQuerySchema, StateListQuerySchema, SubregionListQuerySchema } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import {
	buildCityListWhere,
	buildCountryListWhere,
	buildRegionListWhere,
	buildStateListWhere,
	buildSubregionListWhere,
	CITY_SORT_COLUMNS,
	COUNTRY_INCLUDES,
	COUNTRY_SORT_COLUMNS,
	LIVE_ONLY,
	parseInclude,
	REGION_INCLUDES,
	REGION_SORT_COLUMNS,
	STATE_SORT_COLUMNS,
	SUBREGION_SORT_COLUMNS,
} from "../persistence/geo-list-query";

describe("geo list where builders", () => {
	it("excludes soft-deleted rows in every geo list, even without filters", () => {
		expect(buildRegionListWhere(RegionListQuerySchema.parse({}), undefined)).toEqual({ AND: [{ isDeleted: false }] });
		expect(buildSubregionListWhere(SubregionListQuerySchema.parse({}), undefined)).toEqual({ AND: [{ isDeleted: false }] });
		expect(buildCountryListWhere(CountryListQuerySchema.parse({}), undefined)).toEqual({ AND: [{ isDeleted: false }] });
		expect(buildStateListWhere(StateListQuerySchema.parse({}), undefined)).toEqual({ AND: [{ isDeleted: false }] });
		expect(buildCityListWhere(CityListQuerySchema.parse({}), undefined)).toEqual({ AND: [{ isDeleted: false }] });
	});

	it("narrows to the fuzzy-search ids and maps code filters case-insensitively", () => {
		const query = CityListQuerySchema.parse({ filter: { countryCode: { eq: "my" }, stateId: { in: "1,2" } } });
		expect(buildCityListWhere(query, [3, 4])).toEqual({
			AND: [{ isDeleted: false }, { stateId: { in: [1, 2] } }, { countryCode: { equals: "my", mode: "insensitive" } }, { id: { in: [3, 4] } }],
		});
	});

	it("an empty search result narrows to nothing rather than to everything", () => {
		expect(buildRegionListWhere(RegionListQuerySchema.parse({}), [])).toEqual({ AND: [{ isDeleted: false }, { id: { in: [] } }] });
	});

	it("maps a subregion's regionId and a state's countryId filters onto their columns", () => {
		expect(buildSubregionListWhere(SubregionListQuerySchema.parse({ filter: { regionId: { eq: "3" } } }), undefined).AND).toContainEqual({ regionId: { equals: 3 } });
		expect(buildStateListWhere(StateListQuerySchema.parse({ filter: { countryId: { eq: "132" } } }), undefined).AND).toContainEqual({ countryId: { equals: 132 } });
	});
});

describe("every geo list's filters and sort columns", () => {
	const SEARCH_IDS = [7];

	it("maps each whitelisted filter onto its column, plus the search ids", () => {
		const flag = { eq: "true" };
		expect(buildRegionListWhere(RegionListQuerySchema.parse({ filter: { id: { eq: "1" }, flag } }), SEARCH_IDS).AND).toHaveLength(4);
		expect(buildSubregionListWhere(SubregionListQuerySchema.parse({ filter: { id: { eq: "1" }, regionId: { eq: "3" }, flag } }), SEARCH_IDS).AND).toHaveLength(5);
		expect(
			buildCountryListWhere(
				CountryListQuerySchema.parse({ filter: { id: { eq: "1" }, iso2: { eq: "MY" }, regionId: { eq: "3" }, subregionId: { eq: "9" }, flag } }),
				SEARCH_IDS,
			).AND,
		).toHaveLength(7);
		expect(
			buildStateListWhere(StateListQuerySchema.parse({ filter: { id: { eq: "1" }, countryId: { eq: "1" }, countryCode: { eq: "MY" }, flag } }), SEARCH_IDS).AND,
		).toHaveLength(6);
		expect(
			buildCityListWhere(
				CityListQuerySchema.parse({ filter: { id: { eq: "1" }, stateId: { eq: "1" }, countryId: { eq: "1" }, countryCode: { eq: "MY" }, stateCode: { eq: "10" }, flag } }),
				SEARCH_IDS,
			).AND,
		).toHaveLength(8);
	});

	it("maps every sortable field to its column", () => {
		expect(Object.values(REGION_SORT_COLUMNS).map((column) => column("desc"))).toStrictEqual([{ id: "desc" }, { name: "desc" }]);
		expect(Object.values(SUBREGION_SORT_COLUMNS).map((column) => column("desc"))).toStrictEqual([{ id: "desc" }, { name: "desc" }]);
		expect(Object.values(COUNTRY_SORT_COLUMNS).map((column) => column("desc"))).toStrictEqual([{ id: "desc" }, { name: "desc" }, { iso2: "desc" }]);
		expect(Object.values(STATE_SORT_COLUMNS).map((column) => column("desc"))).toStrictEqual([{ id: "desc" }, { name: "desc" }, { countryCode: "desc" }, { iso2: "desc" }]);
		expect(Object.values(CITY_SORT_COLUMNS).map((column) => column("desc"))).toStrictEqual([{ id: "desc" }, { name: "desc" }, { countryCode: "desc" }, { stateCode: "desc" }]);
	});
});

describe("parseInclude", () => {
	it("is undefined without an include, or when no token matches", () => {
		expect(parseInclude(undefined, REGION_INCLUDES)).toBeUndefined();
		expect(parseInclude("", REGION_INCLUDES)).toBeUndefined();
		expect(parseInclude("cities", REGION_INCLUDES)).toBeUndefined();
	});

	it("merges the matching fragments, trimming tokens, and loads only live children", () => {
		expect(parseInclude(" subregions , countries", REGION_INCLUDES)).toEqual({ subregions: LIVE_ONLY, countries: LIVE_ONLY });
		expect(parseInclude("region,states", COUNTRY_INCLUDES)).toEqual({ regionRelation: true, states: LIVE_ONLY });
	});
});
