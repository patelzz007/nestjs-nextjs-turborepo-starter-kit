// ============================================
// prisma/seed/volume.ts - how much generated data the development seed writes (plan item P-06)
// ============================================
// Owner decision Q-4 (2026-12-05): 10× today's rows on every GENERATED table, so lists, pagination and analytics look
// like production. The fixed rows (demo logins, the KL + Melaka merchant and branches — `@workspace/demo-accounts`) are
// never multiplied. Every count the seed modules use comes from here, so the volume is changed in one place; the
// seed's time budget (Q-5: at most 3× the pre-change seed time) is checked by `seed-timing.ts`.

/** The multiplier the owner chose for generated tables (Q-4). */
export const SEED_VOLUME_MULTIPLIER = 10;

/**
 * The counts before P-06 (2026-12-04), kept so the multiplier is visible and the spec can prove the ratio.
 *
 * **Design:** a frozen data table (OCP: a new generated table is a new key).
 */
export const BASE_SEED_VOLUME: Readonly<{
	products: number;
	categories: number;
	extraUsers: number;
	inactiveExtraUsers: number;
	rewardsPerNetworkLocation: number;
	generalVisitsPerNetworkLocation: number;
	historyBillsPerDayScale: number;
}> = Object.freeze({
	products: 70,
	categories: 70,
	extraUsers: 20,
	inactiveExtraUsers: 3,
	rewardsPerNetworkLocation: 50,
	generalVisitsPerNetworkLocation: 18,
	historyBillsPerDayScale: 1,
});

/**
 * The counts the seed writes: {@link BASE_SEED_VOLUME} × {@link SEED_VOLUME_MULTIPLIER}.
 *
 * **How to use:** `SEED_VOLUME.products` in the products seed, `SEED_VOLUME.extraUsers` in the extra users, …
 * **Where to use:** every seed module that generates a variable number of rows; never for fixed rows.
 * **Design:** derived once from the base table (DRY; the multiplier is the single knob).
 */
export const SEED_VOLUME: typeof BASE_SEED_VOLUME = Object.freeze({
	products: BASE_SEED_VOLUME.products * SEED_VOLUME_MULTIPLIER,
	categories: BASE_SEED_VOLUME.categories * SEED_VOLUME_MULTIPLIER,
	extraUsers: BASE_SEED_VOLUME.extraUsers * SEED_VOLUME_MULTIPLIER,
	inactiveExtraUsers: BASE_SEED_VOLUME.inactiveExtraUsers * SEED_VOLUME_MULTIPLIER,
	rewardsPerNetworkLocation: BASE_SEED_VOLUME.rewardsPerNetworkLocation * SEED_VOLUME_MULTIPLIER,
	generalVisitsPerNetworkLocation: BASE_SEED_VOLUME.generalVisitsPerNetworkLocation * SEED_VOLUME_MULTIPLIER,
	historyBillsPerDayScale: BASE_SEED_VOLUME.historyBillsPerDayScale * SEED_VOLUME_MULTIPLIER,
});

/**
 * The fewest rows each volume table must hold after `pnpm db:seed -- --scenario development` (plan item P-07):
 * `pnpm db:check-seed-coverage` fails below them, so a volume regression is caught in CI.
 *
 * Each minimum is what the generated part alone writes (fixed rows only add to it). The merchant network's reward
 * minimum is one branch's worth: the branch list lives in the network plan, which loads the Prisma client, and the
 * read-only checker must not load the seed's write client.
 *
 * **How to use:** pass to `new SeedCoverageAuditor(…, SEED_MINIMUM_ROWS)`.
 * **Where to use:** `scripts/db.ts check-seed-coverage` only.
 * **Design:** a data table keyed by Postgres table name (OCP: a new volume table is a new key); values derived from
 * {@link SEED_VOLUME} (DRY — the multiplier stays the single knob).
 */
export const SEED_MINIMUM_ROWS: Readonly<Record<string, number>> = Object.freeze({
	Product: SEED_VOLUME.products,
	SampleCategory: SEED_VOLUME.categories,
	User: SEED_VOLUME.extraUsers,
	Reward: SEED_VOLUME.rewardsPerNetworkLocation,
});
