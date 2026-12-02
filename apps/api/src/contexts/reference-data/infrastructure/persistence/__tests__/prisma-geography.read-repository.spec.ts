import {
	CityListQuerySchema,
	CountryListQuerySchema,
	GeoAutocompleteQuerySchema,
	GeoExportQuerySchema,
	RegionListQuerySchema,
	StateListQuerySchema,
	SubregionListQuerySchema,
} from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import { PrismaReadExecutor } from "../../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import type { GeoChildLevel } from "../../../domain/policies/geo-cascade.policy";
import { PrismaGeographyReadRepository } from "../prisma-geography.read-repository";
import { CITY_ID, CITY_ROW, COUNTRY_ID, COUNTRY_ROW, REGION_ID, REGION_ROW, STATE_ID, STATE_ROW, SUBREGION_ID, SUBREGION_ROW } from "./geo-test-rows";

const ADMIN: ActorContext = {
	kind: "user",
	userId: "admin-1",
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: true,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
/** How many live rows the stats test finds at each level. */
const COUNT = 4;

describe("PrismaGeographyReadRepository", () => {
	const prisma = new RecordingPrisma();
	const geography = new PrismaGeographyReadRepository(new PrismaReadExecutor(prisma.transactions()));

	beforeEach(() => {
		prisma.reset();
	});

	it("counts the live rows at every level", async () => {
		prisma.answer("region.count", COUNT).answer("subregion.count", COUNT).answer("country.count", COUNT).answer("state.count", COUNT).answer("city.count", COUNT);

		await expect(geography.stats(ADMIN)).resolves.toStrictEqual({ regions: COUNT, subregions: COUNT, countries: COUNT, states: COUNT, cities: COUNT });
	});

	it("autocompletes across every level, scoped to a country when asked", async () => {
		prisma
			.answer("region.findMany", [REGION_ROW])
			.answer("subregion.findMany", [SUBREGION_ROW])
			.answer("country.findMany", [COUNTRY_ROW])
			.answer("state.findMany", [STATE_ROW])
			.answer("city.findMany", [CITY_ROW]);

		const all = await geography.autocomplete(ADMIN, GeoAutocompleteQuerySchema.parse({ q: "a", limit: "20" }));
		await geography.autocomplete(ADMIN, GeoAutocompleteQuerySchema.parse({ q: "a", country: "MY" }));

		expect(all.map((item) => item.entityType)).toStrictEqual(["region", "subregion", "country", "state", "city"]);
		expect(all).toMatchObject([
			{ countryCode: null },
			{},
			{ countryCode: "MY", latitude: 2.5, emoji: "🇲🇾" },
			{ stateCode: "10", latitude: null, longitude: 101.5 },
			{ latitude: 3.07 },
		]);
		expect(prisma.argsOf("city.findMany")).toMatchObject([{ where: { name: { contains: "a" } } }, { where: { countryCode: "MY" } }]);
	});

	it("exports the cities of the matching countries, and nothing when none match", async () => {
		prisma.answer("country.findMany", [COUNTRY_ROW], []).answer("state.findMany", [STATE_ROW]).answer("city.findMany", [CITY_ROW]);

		await expect(geography.exportCities(ADMIN, GeoExportQuerySchema.parse({ countryCode: "MY", regionId: String(REGION_ID) }))).resolves.toMatchObject([{ id: CITY_ID }]);
		await expect(geography.exportCities(ADMIN, GeoExportQuerySchema.parse({}))).resolves.toStrictEqual([]);
		expect(prisma.argsOf("country.findMany")).toMatchObject([{ where: { iso2: "MY", regionId: REGION_ID } }, { where: { isDeleted: false } }]);
	});

	it("previews a cascade from each root level, counting only the levels it reaches", async () => {
		prisma
			.answer("region.findFirst", REGION_ROW)
			.answer("subregion.findFirst", SUBREGION_ROW)
			.answer("country.findFirst", COUNTRY_ROW, null)
			.answer("state.findFirst", STATE_ROW)
			.answer("subregion.count", 1)
			.answer("country.count", 2)
			.answer("state.count", 3)
			.answer("city.count", COUNT);
		const levels: readonly GeoChildLevel[] = ["subregions", "countries", "states", "cities"];

		await expect(geography.cascadePreview(ADMIN, "region", REGION_ID, levels)).resolves.toStrictEqual({
			entity: "region",
			id: REGION_ID,
			name: "Asia",
			willDelete: { subregions: 1, countries: 2, states: 3, cities: COUNT },
		});
		await expect(geography.cascadePreview(ADMIN, "subregion", SUBREGION_ID, levels)).resolves.toMatchObject({ willDelete: { countries: 2, states: 3, cities: COUNT } });
		await expect(geography.cascadePreview(ADMIN, "country", COUNTRY_ID, levels)).resolves.toMatchObject({ willDelete: { states: 3, cities: COUNT } });
		await expect(geography.cascadePreview(ADMIN, "country", COUNTRY_ID, levels)).resolves.toBeNull();
		await expect(geography.cascadePreview(ADMIN, "state", STATE_ID, levels)).resolves.toStrictEqual({
			entity: "state",
			id: STATE_ID,
			name: "Selangor",
			willDelete: { cities: COUNT },
		});
	});

	it("gets one row of each level, or none", async () => {
		prisma
			.answer("region.findFirst", REGION_ROW, null)
			.answer("subregion.findFirst", SUBREGION_ROW, null)
			.answer("country.findFirst", COUNTRY_ROW, null)
			.answer("state.findFirst", STATE_ROW, null)
			.answer("city.findFirst", CITY_ROW, null);

		await expect(geography.getRegion(ADMIN, REGION_ID)).resolves.toMatchObject({ id: REGION_ID });
		await expect(geography.getRegion(ADMIN, REGION_ID)).resolves.toBeNull();
		await expect(geography.getSubregion(ADMIN, SUBREGION_ID)).resolves.toMatchObject({ id: SUBREGION_ID });
		await expect(geography.getSubregion(ADMIN, SUBREGION_ID)).resolves.toBeNull();
		await expect(geography.getCountry(ADMIN, COUNTRY_ID)).resolves.toMatchObject({ id: COUNTRY_ID });
		await expect(geography.getCountry(ADMIN, COUNTRY_ID)).resolves.toBeNull();
		await expect(geography.getState(ADMIN, STATE_ID)).resolves.toMatchObject({ id: STATE_ID });
		await expect(geography.getState(ADMIN, STATE_ID)).resolves.toBeNull();
		await expect(geography.getCity(ADMIN, CITY_ID)).resolves.toMatchObject({ id: CITY_ID });
		await expect(geography.getCity(ADMIN, CITY_ID)).resolves.toBeNull();
	});

	it("lists regions page after page, searched by trigram then by substring, with their includes", async () => {
		prisma
			.answer("$queryRaw", [{ id: REGION_ID }], [], [{ id: REGION_ID }])
			.answer("region.findMany", [{ ...REGION_ROW, subregions: [SUBREGION_ROW], countries: [COUNTRY_ROW] }], [{ ...REGION_ROW, id: REGION_ID + 1 }])
			.answer("region.count", 2);

		const first = await geography.listRegions(ADMIN, RegionListQuerySchema.parse({ limit: "1", search: "asi", include: "subregions,countries" }));
		const next = await geography.listRegions(ADMIN, RegionListQuerySchema.parse({ limit: "1", search: "asi", cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ id: REGION_ID, subregions: [{ id: SUBREGION_ID }], countries: [{ id: COUNTRY_ID }] }]);
		expect(next.items).toMatchObject([{ id: REGION_ID + 1 }]);
		expect(prisma.sqlOf("$queryRaw").some((sql: string): boolean => sql.includes("ILIKE"))).toBe(true);
	});

	it("lists subregions, countries, states and cities with and without their includes", async () => {
		prisma
			.answer("subregion.findMany", [{ ...SUBREGION_ROW, region: REGION_ROW }], [SUBREGION_ROW])
			.answer("subregion.count", 2)
			.answer("country.findMany", [{ ...COUNTRY_ROW, regionRelation: REGION_ROW, subregionRelation: null, states: [STATE_ROW], cities: [CITY_ROW] }], [COUNTRY_ROW])
			.answer("country.count", 2)
			.answer("state.findMany", [{ ...STATE_ROW, country: COUNTRY_ROW, cities: [CITY_ROW] }], [STATE_ROW])
			.answer("state.count", 2)
			.answer("city.findMany", [{ ...CITY_ROW, state: STATE_ROW, country: COUNTRY_ROW }], [CITY_ROW])
			.answer("city.count", 2);

		const subregions = await geography.listSubregions(ADMIN, SubregionListQuerySchema.parse({ limit: "1", include: "region" }));
		await geography.listSubregions(ADMIN, SubregionListQuerySchema.parse({ limit: "1", cursor: subregions.nextCursor }));
		const countries = await geography.listCountries(ADMIN, CountryListQuerySchema.parse({ limit: "1", include: "region,subregion,states,cities" }));
		await geography.listCountries(ADMIN, CountryListQuerySchema.parse({ limit: "1", cursor: countries.nextCursor }));
		const states = await geography.listStates(ADMIN, StateListQuerySchema.parse({ limit: "1", include: "country,cities" }));
		await geography.listStates(ADMIN, StateListQuerySchema.parse({ limit: "1", cursor: states.nextCursor }));
		const cities = await geography.listCities(ADMIN, CityListQuerySchema.parse({ limit: "1", include: "state,country" }));
		await geography.listCities(ADMIN, CityListQuerySchema.parse({ limit: "1", cursor: cities.nextCursor }));

		expect(subregions.items).toMatchObject([{ region: { id: REGION_ID } }]);
		expect(countries.items).toMatchObject([{ regionRelation: { id: REGION_ID }, subregionRelation: null, states: [{ id: STATE_ID }], cities: [{ id: CITY_ID }] }]);
		expect(states.items).toMatchObject([{ country: { id: COUNTRY_ID }, cities: [{ id: CITY_ID }] }]);
		expect(cities.items).toMatchObject([{ state: { id: STATE_ID }, country: { id: COUNTRY_ID } }]);
		const [withInclude, withoutInclude] = prisma.argsOf("city.findMany");
		expect(withInclude).toMatchObject({ include: { state: true, country: true } });
		expect(withoutInclude).not.toHaveProperty("include");
	});

	it("breaks a name sort's ties by id at every level", async () => {
		prisma
			.answer("region.findMany", [])
			.answer("region.count", 0)
			.answer("subregion.findMany", [])
			.answer("subregion.count", 0)
			.answer("country.findMany", [])
			.answer("country.count", 0)
			.answer("state.findMany", [])
			.answer("state.count", 0)
			.answer("city.findMany", [])
			.answer("city.count", 0);

		await geography.listRegions(ADMIN, RegionListQuerySchema.parse({ sort: "name" }));
		await geography.listSubregions(ADMIN, SubregionListQuerySchema.parse({ sort: "name" }));
		await geography.listCountries(ADMIN, CountryListQuerySchema.parse({ sort: "name" }));
		await geography.listStates(ADMIN, StateListQuerySchema.parse({ sort: "name" }));
		await geography.listCities(ADMIN, CityListQuerySchema.parse({ sort: "name" }));

		const orders = ["region", "subregion", "country", "state", "city"].flatMap((model: string) => prisma.argsOf(`${model}.findMany`));
		expect(orders).toMatchObject(orders.map(() => ({ orderBy: [{ name: "asc" }, { id: "asc" }] })));
	});
});
