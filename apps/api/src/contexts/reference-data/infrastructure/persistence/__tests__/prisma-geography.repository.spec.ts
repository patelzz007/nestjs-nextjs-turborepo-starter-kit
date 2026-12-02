import {
	CreateCitySchema,
	CreateCountrySchema,
	CreateRegionSchema,
	CreateStateSchema,
	CreateSubregionSchema,
	epochMs,
	UpdateCitySchema,
	UpdateCountrySchema,
	UpdateRegionSchema,
	UpdateStateSchema,
	UpdateSubregionSchema,
} from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import type { AuditLogWriter } from "../../../../../platform/infrastructure/audit/audit-log.repository";
import type { GeoChildLevel } from "../../../domain/policies/geo-cascade.policy";
import type { GeoImportRow } from "../../../domain/policies/geo-import.policy";
import type { GeoEntityKind, GeoParentKind } from "../../../domain/value-objects/geo-entity-kind.value-object";
import { GEO_IMPORT_INSERT_CHUNK_SIZE, PrismaGeographyRepository } from "../prisma-geography.repository";
import { ReferenceDataScopeFactory } from "../reference-data-scope.factory";
import { CITY_ID, CITY_ROW, COUNTRY_ID, COUNTRY_ROW, REGION_ID, REGION_ROW, STATE_ID, STATE_ROW, SUBREGION_ID, SUBREGION_ROW } from "./geo-test-rows";

const NOW = epochMs(1_800_000_000_000);
const STAMP = { deletedAt: NOW, deletedBy: "admin-1" };
const ENTITIES: readonly GeoEntityKind[] = ["region", "subregion", "country", "state", "city"];
const PARENTS: readonly GeoParentKind[] = ["region", "subregion", "country", "state"];
const LEVELS: readonly GeoChildLevel[] = ["subregions", "countries", "states", "cities"];

describe("PrismaGeographyRepository", () => {
	const prisma = new RecordingPrisma();
	const geography = new PrismaGeographyRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("serializes imports on an advisory lock, and tells a live parent from a gone one", async () => {
		prisma.answer("region.count", 1, 0).answer("subregion.count", 1).answer("country.count", 1).answer("state.count", 1);

		await geography.lockImports();

		await expect(geography.isLive("region", REGION_ID)).resolves.toBe(true);
		await expect(geography.isLive("region", REGION_ID)).resolves.toBe(false);
		await expect(Promise.all(PARENTS.filter((parent) => parent !== "region").map((parent) => geography.isLive(parent, 1)))).resolves.toStrictEqual([true, true, true]);
		expect(prisma.sqlOf("$executeRaw").some((sql: string): boolean => sql.includes("pg_advisory_xact_lock"))).toBe(true);
	});

	it("creates a row at every level", async () => {
		prisma
			.answer("region.create", REGION_ROW)
			.answer("subregion.create", SUBREGION_ROW)
			.answer("country.create", COUNTRY_ROW)
			.answer("state.create", STATE_ROW)
			.answer("city.create", CITY_ROW);

		await expect(geography.createRegion(CreateRegionSchema.parse({ name: "Asia" }))).resolves.toMatchObject({ id: REGION_ID });
		await expect(geography.createSubregion(CreateSubregionSchema.parse({ name: "South-Eastern Asia", regionId: REGION_ID }))).resolves.toMatchObject({ id: SUBREGION_ID });
		await expect(geography.createCountry(CreateCountrySchema.parse({ name: "Malaysia" }))).resolves.toMatchObject({ id: COUNTRY_ID });
		await expect(geography.createState(CreateStateSchema.parse({ name: "Selangor", countryCode: "MY", countryId: COUNTRY_ID }))).resolves.toMatchObject({ id: STATE_ID });
		await expect(
			geography.createCity(
				CreateCitySchema.parse({ name: "Shah Alam", stateCode: "10", countryCode: "MY", stateId: STATE_ID, countryId: COUNTRY_ID, latitude: 3, longitude: 101 }),
			),
		).resolves.toMatchObject({ id: CITY_ID });
	});

	it("updates a live row at every level and reads it back, or finds none to update", async () => {
		prisma
			.answer("region.updateMany", { count: 1 }, { count: 0 })
			.answer("region.findUniqueOrThrow", REGION_ROW)
			.answer("subregion.updateMany", { count: 1 }, { count: 0 })
			.answer("subregion.findUniqueOrThrow", SUBREGION_ROW)
			.answer("country.updateMany", { count: 1 }, { count: 0 })
			.answer("country.findUniqueOrThrow", COUNTRY_ROW)
			.answer("state.updateMany", { count: 1 }, { count: 0 })
			.answer("state.findUniqueOrThrow", STATE_ROW)
			.answer("city.updateMany", { count: 1 }, { count: 0 })
			.answer("city.findUniqueOrThrow", CITY_ROW);
		const rename = { name: "Renamed" };

		await expect(geography.updateRegion(REGION_ID, UpdateRegionSchema.parse(rename), NOW)).resolves.toMatchObject({ id: REGION_ID });
		await expect(geography.updateRegion(REGION_ID, UpdateRegionSchema.parse(rename), NOW)).resolves.toBeNull();
		await expect(geography.updateSubregion(SUBREGION_ID, UpdateSubregionSchema.parse(rename), NOW)).resolves.toMatchObject({ id: SUBREGION_ID });
		await expect(geography.updateSubregion(SUBREGION_ID, UpdateSubregionSchema.parse(rename), NOW)).resolves.toBeNull();
		await expect(geography.updateCountry(COUNTRY_ID, UpdateCountrySchema.parse(rename), NOW)).resolves.toMatchObject({ id: COUNTRY_ID });
		await expect(geography.updateCountry(COUNTRY_ID, UpdateCountrySchema.parse(rename), NOW)).resolves.toBeNull();
		await expect(geography.updateState(STATE_ID, UpdateStateSchema.parse(rename), NOW)).resolves.toMatchObject({ id: STATE_ID });
		await expect(geography.updateState(STATE_ID, UpdateStateSchema.parse(rename), NOW)).resolves.toBeNull();
		await expect(geography.updateCity(CITY_ID, UpdateCitySchema.parse(rename), NOW)).resolves.toMatchObject({ id: CITY_ID });
		await expect(geography.updateCity(CITY_ID, UpdateCitySchema.parse(rename), NOW)).resolves.toBeNull();
		expect(prisma.argsOf("city.updateMany")).toMatchObject([{ where: { id: CITY_ID, isDeleted: false }, data: { name: "Renamed", updatedAt: BigInt(NOW) } }, {}]);
	});

	it("soft-deletes one live row at every level, and reports a row already gone", async () => {
		for (const entity of ENTITIES) {
			prisma.answer(`${entity}.updateMany`, { count: 1 }, { count: 0 });
		}

		await expect(Promise.all(ENTITIES.map((entity) => geography.softDelete(entity, 1, STAMP)))).resolves.toStrictEqual([true, true, true, true, true]);
		await expect(Promise.all(ENTITIES.map((entity) => geography.softDelete(entity, 1, STAMP)))).resolves.toStrictEqual([false, false, false, false, false]);
		expect(prisma.argsOf("region.updateMany")).toMatchObject([
			{ where: { id: 1, isDeleted: false }, data: { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: "admin-1" } },
			{},
		]);
	});

	it("soft-deletes each level a root reaches, and skips the levels it does not", async () => {
		for (const parent of PARENTS) {
			for (const level of LEVELS) {
				await geography.softDeleteDescendants(parent, 1, level, STAMP);
			}
		}

		expect(prisma.callsTo("subregion.updateMany")).toHaveLength(1);
		expect(prisma.callsTo("country.updateMany")).toHaveLength(2);
		expect(prisma.callsTo("state.updateMany")).toHaveLength(3);
		expect(prisma.callsTo("city.updateMany")).toHaveLength(PARENTS.length);
	});

	it("reads live ids and named rows at every level, reading nothing for an empty ask", async () => {
		// Each table answers only the columns its read selects.
		prisma
			.answer("region.findMany", [{ id: 1, name: "One" }])
			.answer("subregion.findMany", [{ id: 1, name: "One", regionId: REGION_ID }])
			.answer("country.findMany", [{ id: 1, name: "One" }])
			.answer("state.findMany", [{ id: 1, name: "One", countryId: COUNTRY_ID }])
			.answer("city.findMany", [{ id: CITY_ID, name: "Shah Alam", stateId: STATE_ID }]);

		await expect(geography.liveIds("region", new Set())).resolves.toStrictEqual(new Set());
		await expect(Promise.all(PARENTS.map((parent) => geography.liveIds(parent, new Set([1, 2]))))).resolves.toStrictEqual(PARENTS.map(() => new Set([1])));
		await expect(geography.liveNamedRows("city", [])).resolves.toStrictEqual([]);
		await expect(Promise.all(ENTITIES.map((entity) => geography.liveNamedRows(entity, ["One"])))).resolves.toStrictEqual([
			[{ id: 1, name: "One", parentId: null }],
			[{ id: 1, name: "One", parentId: REGION_ID }],
			[{ id: 1, name: "One", parentId: null }],
			[{ id: 1, name: "One", parentId: COUNTRY_ID }],
			[{ id: CITY_ID, name: "Shah Alam", parentId: STATE_ID }],
		]);
	});

	it("touches matched rows at every level, writing nothing for none", async () => {
		await geography.touch("region", [], NOW);
		for (const entity of ENTITIES) {
			await geography.touch(entity, [1], NOW);
		}

		expect(ENTITIES.map((entity) => prisma.argsOf(`${entity}.updateMany`))).toStrictEqual(
			ENTITIES.map(() => [{ where: { id: { in: [1] }, isDeleted: false }, data: { updatedAt: BigInt(NOW) } }]),
		);
	});

	it("inserts imported rows per table in bounded chunks", async () => {
		const cities: GeoImportRow[] = Array.from({ length: GEO_IMPORT_INSERT_CHUNK_SIZE + 1 }, (_unused: undefined, index: number): GeoImportRow => ({
			entity: "city",
			row: { name: `City ${String(index)}`, stateId: STATE_ID, countryId: COUNTRY_ID, stateCode: "10", countryCode: "MY" },
		}));

		await geography.insertImportRows([
			{ entity: "region", row: { name: "Asia" } },
			{ entity: "subregion", row: { name: "South-Eastern Asia", regionId: REGION_ID } },
			{ entity: "country", row: { name: "Malaysia" } },
			{ entity: "state", row: { name: "Selangor", countryId: COUNTRY_ID, countryCode: "MY" } },
			...cities,
		]);

		expect(prisma.callsTo("city.createMany")).toHaveLength(2);
		expect(prisma.argsOf("region.createMany")).toStrictEqual([{ data: [{ name: "Asia" }] }, { data: [] }]);
		expect(prisma.argsOf("state.createMany")).toMatchObject([{ data: [{ name: "Selangor", countryId: COUNTRY_ID, countryCode: "MY" }] }, { data: [] }]);
	});
});

describe("ReferenceDataScopeFactory", () => {
	it("builds the geography repository and the request audit on the unit-of-work transaction", async () => {
		const events = new TransactionalEventCollector();
		const db = new RecordingPrisma().client;
		const audited: { readonly db: AuditLogWriter; readonly result: object }[] = [];
		const scope = new ReferenceDataScopeFactory({
			recordInTransaction: (tx: AuditLogWriter, result: object): Promise<void> => {
				audited.push({ db: tx, result });
				return Promise.resolve();
			},
		}).create(db, events);

		await scope.requestAudit.recordInTransaction({ id: REGION_ID });

		expect(scope.geography).toBeInstanceOf(PrismaGeographyRepository);
		expect(scope.events).toBe(events);
		expect(audited.map((entry) => ({ sameTransaction: entry.db === db, result: entry.result }))).toStrictEqual([{ sameTransaction: true, result: { id: REGION_ID } }]);
	});
});
