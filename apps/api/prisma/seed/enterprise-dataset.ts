import type { LocationScopeType, LocationStatus, MembershipRole, PilotCity } from "@prisma/client";
import { DAY_MS } from "@workspace/shared";

import { ProductFactory, type ProductSeedRow } from "./factories/product.factory";
import { padIndex } from "./factories/seed-text";
import { seedFaker } from "./seed-faker";
import { placesIn, type Place, type SeedState } from "./seed-places";
import { uuid } from "./seed-uuid";

// ---------------------------------------------------------------------------
// `enterprise` scenario dataset — a PURE builder (no Prisma access) so the
// exact rows a seed produces can be unit-tested.
//
// Determinism contract:
//   • Structure (ids, emails, codes, SKUs, which member has which role and
//     which location) depends only on the dataset SIZES — never on --seed.
//     Re-running with another --seed therefore updates the same rows in place
//     instead of piling up a second tenant.
//   • Attributes (names, phones, addresses, prices, stock, dates) come from
//     @faker-js/faker (the seed's en_MY locale; real Kuala Lumpur and Melaka
//     postcodes from seed-places.ts) seeded by
//     --seed — the same --seed always produces identical values.
//   • Timestamps are offsets from a FIXED epoch, never `Date.now()`.
// ---------------------------------------------------------------------------

/** Anchor for every generated timestamp: 2026-01-01T00:00:00.000Z. */
export const ENTERPRISE_SEED_EPOCH_MS = 1_767_225_600_000;

/** Namespace for `uuid.uuidFor` — keeps enterprise ids disjoint from other seeders. */
const ID_NAMESPACE = "enterprise-seed";

export const ENTERPRISE_TENANT_SLUG = "northwind-enterprise";
export const ENTERPRISE_EMAIL_DOMAIN = "enterprise.example.com";
export const ENTERPRISE_OWNER_EMAIL = `owner@${ENTERPRISE_EMAIL_DOMAIN}`;

export interface EnterpriseDatasetSizes {
	/** Tenant locations (each member scope row gets its location role from seedLocationRoles). */
	readonly locations: number;
	/** Tenant members, INCLUDING the owner. */
	readonly members: number;
	readonly products: number;
}

/** Sized to finish in well under a minute on a laptop Postgres. */
export const ENTERPRISE_DATASET_SIZES: EnterpriseDatasetSizes = {
	locations: 25,
	members: 250,
	products: 500,
};

/** Every Nth member (after the owner) is a MANAGER covering all locations; the rest are CASHIERs. */
const MANAGER_EVERY_NTH_MEMBER = 25;
/** Member index 1 is always a MANAGER, so even a small dataset has one. */
const FIRST_MANAGER_MEMBER_INDEX = 1;
/** Every Nth location (1-based) is still awaiting approval, to exercise non-ACTIVE stores. */
const PENDING_LOCATION_EVERY_NTH = 10;

const MAX_MEMBER_TENURE_DAYS = 720;
const MAX_LOCATION_AGE_DAYS = 900;
const CODE_PAD_WIDTH = 3;
const MEMBER_PAD_WIDTH = 4;
const SKU_PAD_WIDTH = 5;

const OWNER_FULL_NAME = "Nadia Rahman";

const CITIES: readonly PilotCity[] = ["KUALA_LUMPUR", "MELAKA"];

/** The state (as seed-places.ts names it) of each pilot city: its real places come from there. */
const STATE_OF_CITY: Readonly<Record<PilotCity, SeedState>> = { KUALA_LUMPUR: "Kuala Lumpur", MELAKA: "Melaka" };

/** The real places of each pilot city (GeoNames postcodes, seed-places.ts). */
const PLACES_OF_CITY: Readonly<Record<PilotCity, readonly Place[]>> = {
	KUALA_LUMPUR: placesIn(STATE_OF_CITY.KUALA_LUMPUR),
	MELAKA: placesIn(STATE_OF_CITY.MELAKA),
};

export interface EnterpriseTenantRow {
	readonly id: string;
	readonly slug: string;
	readonly displayName: string;
	readonly legalName: string;
	readonly category: string;
	readonly city: PilotCity;
	readonly addressText: string;
	readonly contactEmail: string;
	readonly contactPhone: string;
	readonly createdAt: bigint;
}

export interface EnterpriseLocationRow {
	readonly id: string;
	readonly name: string;
	readonly code: string;
	readonly addressText: string;
	readonly city: PilotCity;
	readonly contactPhone: string;
	readonly status: LocationStatus;
	readonly isPrimary: boolean;
	readonly createdAt: bigint;
}

export type EnterpriseMemberScope =
	| { readonly id: string; readonly scopeType: Extract<LocationScopeType, "ALL_LOCATIONS"> }
	| { readonly id: string; readonly scopeType: Extract<LocationScopeType, "SELECTED">; readonly locationId: string };

export interface EnterpriseMemberRow {
	readonly userId: string;
	readonly membershipId: string;
	readonly email: string;
	readonly fullName: string;
	readonly phone: string;
	readonly role: MembershipRole;
	readonly scope: EnterpriseMemberScope;
	readonly joinedAt: bigint;
}

export interface EnterpriseDataset {
	readonly tenant: EnterpriseTenantRow;
	readonly locations: readonly EnterpriseLocationRow[];
	readonly members: readonly EnterpriseMemberRow[];
	readonly products: readonly ProductSeedRow[];
}

export interface BuildEnterpriseDatasetInput {
	readonly seed: number;
	readonly sizes: EnterpriseDatasetSizes;
	/** Existing category ids products are distributed across (must be non-empty). */
	readonly categoryIds: readonly string[];
}

export class InvalidEnterpriseDatasetError extends Error {
	public constructor(message: string) {
		super(message);
		this.name = "InvalidEnterpriseDatasetError";
	}
}

function enterpriseId(key: string): string {
	return uuid.uuidFor(ID_NAMESPACE, key);
}

function epochMinusDays(days: number): bigint {
	return BigInt(ENTERPRISE_SEED_EPOCH_MS - days * DAY_MS);
}

function assertSizes(sizes: EnterpriseDatasetSizes, categoryIds: readonly string[]): void {
	const counts: readonly [label: string, value: number][] = [
		["locations", sizes.locations],
		["members", sizes.members],
		["products", sizes.products],
	];
	for (const [label, value] of counts) {
		if (!Number.isSafeInteger(value) || value < 1) {
			throw new InvalidEnterpriseDatasetError(`Enterprise dataset needs at least one ${label} (received ${String(value)})`);
		}
	}
	if (categoryIds.length === 0) {
		throw new InvalidEnterpriseDatasetError("Enterprise dataset needs at least one product category id");
	}
}

function buildTenant(): EnterpriseTenantRow {
	return {
		id: enterpriseId("tenant"),
		slug: ENTERPRISE_TENANT_SLUG,
		displayName: "Northwind Retail Group",
		legalName: "Northwind Retail Group Sdn Bhd",
		category: "retail",
		city: "KUALA_LUMPUR",
		addressText: "1 Jalan Ampang, 50450 Kuala Lumpur",
		contactEmail: ENTERPRISE_OWNER_EMAIL,
		contactPhone: "+60320001000",
		createdAt: BigInt(ENTERPRISE_SEED_EPOCH_MS - MAX_LOCATION_AGE_DAYS * DAY_MS),
	};
}

function locationStatusAt(index: number): LocationStatus {
	return (index + 1) % PENDING_LOCATION_EVERY_NTH === 0 ? "PENDING_APPROVAL" : "ACTIVE";
}

/** Location ids by index — structural, so they never depend on the PRNG. */
export function buildEnterpriseLocationId(index: number): string {
	return enterpriseId(`location:${String(index)}`);
}

function buildLocations(seed: number, count: number): EnterpriseLocationRow[] {
	const faker = seedFaker(seed, "locations");
	return Array.from({ length: count }, (_, index): EnterpriseLocationRow => {
		const city = faker.helpers.arrayElement(CITIES);
		const place = faker.helpers.arrayElement(PLACES_OF_CITY[city]);
		const code = `store-${padIndex(index + 1, CODE_PAD_WIDTH)}`;
		const street = faker.location.street();
		return {
			id: buildEnterpriseLocationId(index),
			name: `Northwind — ${street} (${code})`,
			code,
			addressText: `${faker.location.buildingNumber()}, ${street}, ${place.postcode} ${place.city}`,
			city,
			contactPhone: faker.phone.number({ style: "international" }),
			status: locationStatusAt(index),
			isPrimary: index === 0,
			createdAt: epochMinusDays(faker.number.int({ min: 0, max: MAX_LOCATION_AGE_DAYS })),
		};
	});
}

/** Role by member index — structural (see determinism contract above). */
export function enterpriseMemberRoleAt(memberIndex: number): MembershipRole {
	if (memberIndex === 0) return "OWNER";
	if (memberIndex === FIRST_MANAGER_MEMBER_INDEX || memberIndex % MANAGER_EVERY_NTH_MEMBER === 0) return "MANAGER";
	return "CASHIER";
}

const ALL_LOCATION_ROLES: ReadonlySet<MembershipRole> = new Set<MembershipRole>(["OWNER", "MANAGER"]);

function memberScope(memberIndex: number, role: MembershipRole, locations: readonly EnterpriseLocationRow[]): EnterpriseMemberScope {
	const id = enterpriseId(`membership-scope:${String(memberIndex)}`);
	if (ALL_LOCATION_ROLES.has(role)) {
		return { id, scopeType: "ALL_LOCATIONS" };
	}
	const location = locations.at((memberIndex - 1) % locations.length);
	if (location === undefined) {
		throw new InvalidEnterpriseDatasetError(`No location available for member ${String(memberIndex)}`);
	}
	return { id, scopeType: "SELECTED", locationId: location.id };
}

function buildMembers(seed: number, count: number, locations: readonly EnterpriseLocationRow[]): EnterpriseMemberRow[] {
	const faker = seedFaker(seed, "members");
	return Array.from({ length: count }, (_, memberIndex): EnterpriseMemberRow => {
		const role = enterpriseMemberRoleAt(memberIndex);
		const generatedName = faker.person.fullName();
		return {
			userId: enterpriseId(`user:${String(memberIndex)}`),
			membershipId: enterpriseId(`membership:${String(memberIndex)}`),
			email: memberIndex === 0 ? ENTERPRISE_OWNER_EMAIL : `member.${padIndex(memberIndex, MEMBER_PAD_WIDTH)}@${ENTERPRISE_EMAIL_DOMAIN}`,
			fullName: memberIndex === 0 ? OWNER_FULL_NAME : generatedName,
			phone: faker.phone.number({ style: "international" }),
			role,
			scope: memberScope(memberIndex, role, locations),
			joinedAt: epochMinusDays(faker.number.int({ min: 0, max: MAX_MEMBER_TENURE_DAYS })),
		};
	});
}

/**
 * The tenant's catalogue: the shared product factory with the enterprise ids (`product:<0-based index>`), `ENT-`
 * SKUs and the platform's categories, as of the dataset's fixed epoch.
 *
 * **Design:** reuses {@link ProductFactory} (DRY); only the catalogue's options differ (OCP).
 */
function buildProducts(seed: number, count: number, categoryIds: readonly string[]): ProductSeedRow[] {
	const factory = new ProductFactory(seedFaker(seed, "products"), ENTERPRISE_SEED_EPOCH_MS, {
		idOf: (sequence: number): string => enterpriseId(`product:${String(sequence - 1)}`),
		skuPrefix: "ENT",
		skuPadWidth: SKU_PAD_WIDTH,
		categoryIds,
	});
	return factory.buildMany(count);
}

/** Builds the complete enterprise dataset for `seed`. Pure — safe to call in unit tests. */
export function buildEnterpriseDataset(input: BuildEnterpriseDatasetInput): EnterpriseDataset {
	assertSizes(input.sizes, input.categoryIds);
	const tenant = buildTenant();
	const locations = buildLocations(input.seed, input.sizes.locations);
	const members = buildMembers(input.seed, input.sizes.members, locations);
	const products = buildProducts(input.seed, input.sizes.products, input.categoryIds);
	return { tenant, locations, members, products };
}
