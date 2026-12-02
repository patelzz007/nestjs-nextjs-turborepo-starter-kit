import { Prisma, type City as CityRow, type Country as CountryRow, type Region as RegionRow, type State as StateRow, type Subregion as SubregionRow } from "@prisma/client";

import { LIVE_ROW_FIELDS } from "../../../../../platform/infrastructure/persistence/__tests__/base-row-fields";

// TEST-ONLY geo rows as Prisma reads them, one per level of one chain (Asia → South-Eastern Asia → Malaysia →
// Selangor → Shah Alam), for the geography repository specs.

const CREATED_AT = BigInt(Date.UTC(2014, 0, 1));
const UPDATED_AT = BigInt(Date.UTC(2026, 8, 30));
const LIFECYCLE = { ...LIVE_ROW_FIELDS, createdAt: CREATED_AT, updatedAt: UPDATED_AT };

export const REGION_ID = 3;
export const SUBREGION_ID = 9;
export const COUNTRY_ID = 132;
export const STATE_ID = 1949;
export const CITY_ID = 76_001;

export const REGION_ROW: RegionRow = { ...LIFECYCLE, id: REGION_ID, name: "Asia", translations: null, wikiDataId: null, flag: true };

export const SUBREGION_ROW: SubregionRow = {
	...LIFECYCLE,
	id: SUBREGION_ID,
	name: "South-Eastern Asia",
	translations: null,
	wikiDataId: null,
	flag: true,
	regionId: REGION_ID,
};

export const COUNTRY_ROW: CountryRow = {
	...LIFECYCLE,
	id: COUNTRY_ID,
	name: "Malaysia",
	iso3: "MYS",
	numericCode: "458",
	iso2: "MY",
	phonecode: "60",
	capital: "Kuala Lumpur",
	currency: "MYR",
	currencyName: "Malaysian ringgit",
	currencySymbol: "RM",
	tld: ".my",
	native: "Malaysia",
	population: null,
	gdp: null,
	region: "Asia",
	subregion: "South-Eastern Asia",
	nationality: "Malaysian",
	timezones: null,
	translations: null,
	latitude: new Prisma.Decimal("2.50000000"),
	longitude: new Prisma.Decimal("112.50000000"),
	emoji: "🇲🇾",
	emojiU: null,
	wikiDataId: null,
	flag: true,
	regionId: REGION_ID,
	subregionId: SUBREGION_ID,
};

export const STATE_ROW: StateRow = {
	...LIFECYCLE,
	id: STATE_ID,
	name: "Selangor",
	countryCode: "MY",
	fipsCode: null,
	iso2: "10",
	iso3166_2: null,
	type: "state",
	level: null,
	parentId: null,
	native: null,
	latitude: null,
	longitude: new Prisma.Decimal("101.50000000"),
	timezone: null,
	translations: null,
	wikiDataId: null,
	flag: true,
	countryId: COUNTRY_ID,
};

export const CITY_ROW: CityRow = {
	...LIFECYCLE,
	id: CITY_ID,
	name: "Shah Alam",
	stateCode: "10",
	countryCode: "MY",
	latitude: new Prisma.Decimal("3.07000000"),
	longitude: new Prisma.Decimal("101.52000000"),
	native: null,
	timezone: null,
	translations: null,
	wikiDataId: null,
	flag: true,
	stateId: STATE_ID,
	countryId: COUNTRY_ID,
};
