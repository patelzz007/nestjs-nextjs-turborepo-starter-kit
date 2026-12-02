import { describeRoutes, type DispatchCase } from "../../../../../../e2e/support/controller-harness";
import { GeoController } from "../geo.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the service's concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const QUERY = { page: 1 };
const BODY = { name: "Selangor" };
const GEO_ID = 7;

type GeoRoute = Extract<keyof GeoController, string>;

/** Routes that hand the service the actor and their one validated input (a query or a body) as it is. */
const PASS_THROUGH: readonly GeoRoute[] = [
	"autocomplete",
	"importData",
	"validateImport",
	"exportData",
	"cascadePreview",
	"listRegions",
	"createRegion",
	"listSubregions",
	"createSubregion",
	"listCountries",
	"createCountry",
	"listStates",
	"createState",
	"listCities",
	"createCity",
];

/** Routes that read one row by its numeric id, or delete it. */
const BY_ID: readonly GeoRoute[] = [
	"getRegion",
	"deleteRegion",
	"getSubregion",
	"deleteSubregion",
	"getCountry",
	"deleteCountry",
	"getState",
	"deleteState",
	"getCity",
	"deleteCity",
];

/** Routes that change one row: its id from the path, the change from the body. */
const UPDATES: readonly GeoRoute[] = ["updateRegion", "updateSubregion", "updateCountry", "updateState", "updateCity"];

function cases(): DispatchCase<GeoController>[] {
	return [
		{ handler: "getStats", args: [ACTOR], calls: "getStats", with: [ACTOR] },
		...PASS_THROUGH.map((route: GeoRoute): DispatchCase<GeoController> => ({
			handler: route,
			args: [ACTOR, route.startsWith("list") ? QUERY : BODY],
			calls: route,
			with: [ACTOR, route.startsWith("list") ? QUERY : BODY],
		})),
		...BY_ID.map((route: GeoRoute): DispatchCase<GeoController> => ({ handler: route, args: [ACTOR, { id: GEO_ID }], calls: route, with: [ACTOR, GEO_ID] })),
		...UPDATES.map((route: GeoRoute): DispatchCase<GeoController> => ({ handler: route, args: [ACTOR, { id: GEO_ID }, BODY], calls: route, with: [ACTOR, GEO_ID, BODY] })),
	];
}

describeRoutes(GeoController, "controller", cases());
