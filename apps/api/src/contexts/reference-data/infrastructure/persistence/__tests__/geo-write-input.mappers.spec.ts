import { Prisma } from "@prisma/client";
import {
	CreateCitySchema,
	CreateCountrySchema,
	CreateRegionSchema,
	CreateStateSchema,
	CreateSubregionSchema,
	UpdateCitySchema,
	UpdateCountrySchema,
	UpdateRegionSchema,
	UpdateStateSchema,
	UpdateSubregionSchema,
} from "@workspace/shared";
import { describe, expect, it } from "vitest";

import {
	toPrismaCreateCity,
	toPrismaCreateCountry,
	toPrismaCreateRegion,
	toPrismaCreateState,
	toPrismaCreateSubregion,
	toPrismaUpdateCity,
	toPrismaUpdateCountry,
	toPrismaUpdateRegion,
	toPrismaUpdateState,
	toPrismaUpdateSubregion,
} from "../geo-write-input.mappers";

const TRANSLATIONS = { fr: "Europe", de: "Europa" };

/** Every field of a region, through the real contract schema (as the controller receives it). */
const REGION = { name: "Europe", translations: TRANSLATIONS, wikiDataId: "Q46", flag: false };
const SUBREGION = { ...REGION, name: "Western Europe", regionId: 4 };
const COUNTRY = {
	name: "France",
	iso3: "FRA",
	numericCode: "250",
	iso2: "FR",
	phonecode: "33",
	capital: "Paris",
	currency: "EUR",
	currencyName: "Euro",
	currencySymbol: "€",
	tld: ".fr",
	native: "France",
	population: 68_000_000,
	gdp: 3_030_000,
	region: "Europe",
	subregion: "Western Europe",
	nationality: "French",
	timezones: [{ zoneName: "Europe/Paris" }],
	translations: TRANSLATIONS,
	latitude: 46,
	longitude: 2,
	emoji: "🇫🇷",
	emojiU: "U+1F1EB U+1F1F7",
	wikiDataId: "Q142",
	flag: false,
	regionId: 4,
	subregionId: 17,
};
const STATE = {
	name: "Île-de-France",
	countryCode: "FR",
	countryId: 75,
	fipsCode: "A8",
	iso2: "IDF",
	iso3166_2: "FR-IDF",
	type: "region",
	level: 1,
	parentId: 3,
	native: "Île-de-France",
	latitude: 48.8,
	longitude: 2.5,
	timezone: "Europe/Paris",
	translations: TRANSLATIONS,
	wikiDataId: "Q13917",
	flag: false,
};
const CITY = {
	name: "Paris",
	stateCode: "IDF",
	countryCode: "FR",
	stateId: 4796,
	countryId: 75,
	latitude: 48.85,
	longitude: 2.35,
	native: "Paris",
	timezone: "Europe/Paris",
	translations: TRANSLATIONS,
	wikiDataId: "Q90",
	flag: false,
};

describe("geo create mappers", () => {
	// The fixtures carry no JSON null, so a mapper given every field writes exactly what it was given.
	it.each([
		["region", toPrismaCreateRegion(CreateRegionSchema.parse(REGION)), REGION],
		["subregion", toPrismaCreateSubregion(CreateSubregionSchema.parse(SUBREGION)), SUBREGION],
		["country", toPrismaCreateCountry(CreateCountrySchema.parse(COUNTRY)), COUNTRY],
		["state", toPrismaCreateState(CreateStateSchema.parse(STATE)), STATE],
		["city", toPrismaCreateCity(CreateCitySchema.parse(CITY)), CITY],
	])("writes every field a new %s is given", (_entity, written, input) => {
		expect(written).toEqual(input);
	});

	it.each([
		["region", toPrismaCreateRegion(CreateRegionSchema.parse({ name: "Europe" })), { name: "Europe", flag: true }],
		["subregion", toPrismaCreateSubregion(CreateSubregionSchema.parse({ name: "Western Europe", regionId: 4 })), { name: "Western Europe", regionId: 4, flag: true }],
		["country", toPrismaCreateCountry(CreateCountrySchema.parse({ name: "France" })), { name: "France", flag: true }],
		[
			"state",
			toPrismaCreateState(CreateStateSchema.parse({ name: "Île-de-France", countryCode: "FR", countryId: 75 })),
			{ name: "Île-de-France", countryCode: "FR", countryId: 75, flag: true },
		],
		[
			"city",
			toPrismaCreateCity(CreateCitySchema.parse({ name: "Paris", stateCode: "IDF", countryCode: "FR", stateId: 4796, countryId: 75, latitude: 48.85, longitude: 2.35 })),
			{ name: "Paris", stateCode: "IDF", countryCode: "FR", stateId: 4796, countryId: 75, latitude: 48.85, longitude: 2.35, flag: true },
		],
	])("leaves out every optional field a new %s was not given, so the column default applies", (_entity, written, expected) => {
		expect(written).toEqual(expected);
		expect(Object.values(written)).not.toContain(undefined);
	});

	it("writes JSON null as the database NULL, not the JSON value null", () => {
		expect(toPrismaCreateRegion(CreateRegionSchema.parse({ name: "Europe", translations: null })).translations).toBe(Prisma.DbNull);
		expect(toPrismaCreateCountry(CreateCountrySchema.parse({ name: "France", timezones: null, translations: null }))).toMatchObject({
			timezones: Prisma.DbNull,
			translations: Prisma.DbNull,
		});
	});
});

describe("geo update mappers", () => {
	it.each([
		["region", toPrismaUpdateRegion(UpdateRegionSchema.parse(REGION)), REGION],
		["subregion", toPrismaUpdateSubregion(UpdateSubregionSchema.parse(SUBREGION)), SUBREGION],
		["country", toPrismaUpdateCountry(UpdateCountrySchema.parse(COUNTRY)), COUNTRY],
		["state", toPrismaUpdateState(UpdateStateSchema.parse(STATE)), STATE],
		["city", toPrismaUpdateCity(UpdateCitySchema.parse(CITY)), CITY],
	])("writes every field a %s change names", (_entity, written, input) => {
		expect(written).toEqual(input);
	});

	it.each([
		["region", toPrismaUpdateRegion(UpdateRegionSchema.parse({ flag: true }))],
		["subregion", toPrismaUpdateSubregion(UpdateSubregionSchema.parse({ flag: true }))],
		["country", toPrismaUpdateCountry(UpdateCountrySchema.parse({ flag: true }))],
		["state", toPrismaUpdateState(UpdateStateSchema.parse({ flag: true }))],
		["city", toPrismaUpdateCity(UpdateCitySchema.parse({ flag: true }))],
	])("leaves every other column of a %s alone when the change names one field", (_entity, written) => {
		expect(written).toEqual({ flag: true });
	});

	it.each([
		["region", UpdateRegionSchema.safeParse({}).success],
		["country", UpdateCountrySchema.safeParse({}).success],
		["city", UpdateCitySchema.safeParse({}).success],
	])("never reaches the mapper with a %s change that names nothing (the contract refuses it)", (_entity, accepted) => {
		expect(accepted).toBe(false);
	});

	it("clears nullable columns a change sets to null", () => {
		expect(toPrismaUpdateCountry(UpdateCountrySchema.parse({ capital: null, regionId: null, translations: null }))).toEqual({
			capital: null,
			regionId: null,
			translations: Prisma.DbNull,
		});
		expect(toPrismaUpdateState(UpdateStateSchema.parse({ level: null, parentId: null }))).toEqual({ level: null, parentId: null });
	});

	it("writes a single named field and nothing else", () => {
		expect(toPrismaUpdateCity(UpdateCitySchema.parse({ flag: true }))).toEqual({ flag: true });
		expect(toPrismaUpdateSubregion(UpdateSubregionSchema.parse({ regionId: 9 }))).toEqual({ regionId: 9 });
	});
});
