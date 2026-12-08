// The golden CRUD example against a real database: the catalog service's batch writes run in the one RLS
// transaction `PlatformTransactions` opens, so a batch is all or nothing. (Replaces the generic-repository e2e
// that proved the same for `BaseRepository.createMany` before the repository engine was removed.)

import { randomUUID } from "node:crypto";
import { LIST_SLOT_INDEX } from "@workspace/shared";
import type { Prisma } from "@prisma/client";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { InTransactionEventRegistry } from "@kit/core";
import { getApiConfig } from "../src/config/api-config";
import { TypedConfigService } from "../src/config/typed-config.service";
import { CATALOG_WRITE_OPERATION } from "../src/contexts/catalog/application/catalog.operations";
import type { SampleCategoryApplicationService } from "../src/contexts/catalog/application/services/sample-category.application-service";
import { PrismaSampleCategoryService } from "../src/contexts/catalog/infrastructure/persistence/prisma-sample-category.service";
import { systemActor } from "../src/platform/application/actor-context";
import { IntegrationEventMapperRegistry } from "../src/platform/application/events/integration-event-mapper";
import { RequestContextService } from "../src/platform/infrastructure/context/request-context";
import { PlatformOutboxService } from "../src/platform/infrastructure/outbox/platform-outbox.service";
import { PlatformTransactions } from "../src/platform/infrastructure/unit-of-work/platform-transactions";
import { TransactionalEventDispatcher } from "../src/platform/infrastructure/unit-of-work/transactional-event-dispatcher";
import { PrismaService } from "../src/prisma/prisma.service";
import { TenantTransactionService } from "../src/prisma/tenant-transaction.service";

/** `SampleCategory.name` is `@db.VarChar(200)`: one more character makes PostgreSQL refuse the row. */
const NAME_COLUMN_LENGTH = 200;

describe("catalog batches (e2e)", () => {
	let prisma: PrismaService;
	let categories: SampleCategoryApplicationService;
	let verifier: Pool;
	const slugs: string[] = [];
	const actor = systemActor(CATALOG_WRITE_OPERATION, "job", null, "e2e catalog batches", null);

	beforeAll(async () => {
		prisma = new PrismaService(new TypedConfigService(getApiConfig()));
		prisma.onModuleInit();
		await prisma.ensureConnected();
		const transactions = new TenantTransactionService(prisma, new RequestContextService());
		const dispatcher = new TransactionalEventDispatcher<Prisma.TransactionClient>(
			new InTransactionEventRegistry(),
			new IntegrationEventMapperRegistry(),
			new PlatformOutboxService(transactions, new RequestContextService()),
		);
		categories = new PrismaSampleCategoryService(new PlatformTransactions(transactions, dispatcher, { publish: (): Promise<void> => Promise.resolve() }));
		verifier = new Pool({ connectionString: getApiConfig().database.url });
	});

	afterAll(async () => {
		if (slugs.length > 0) {
			await verifier.query('DELETE FROM public."SampleCategory" WHERE slug = ANY($1::text[])', [slugs]);
		}
		await verifier.end();
		await prisma.onApplicationShutdown();
	});

	async function countSlugs(slug: string): Promise<number> {
		const result = await verifier.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM public."SampleCategory" WHERE slug = $1', [slug]);
		return result.rows[LIST_SLOT_INDEX.first]?.count ?? 0;
	}

	it("commits every row of a bulk create, in one transaction", async () => {
		const first = `catalog-batch-${randomUUID()}`;
		const second = `catalog-batch-${randomUUID()}`;
		slugs.push(first, second);

		const created = await categories.createMany(actor, [
			{ name: "First", slug: first },
			{ name: "Second", slug: second },
		]);

		expect(created.map((category) => category.slug)).toStrictEqual([first, second]);
		expect(await countSlugs(first)).toBe(1);
		expect(await countSlugs(second)).toBe(1);
	});

	it("rolls the whole bulk create back when one row fails in the database (a name longer than its VARCHAR(200))", async () => {
		const first = `catalog-batch-${randomUUID()}`;
		const second = `catalog-batch-${randomUUID()}`;
		const failing = `catalog-batch-${randomUUID()}`;
		slugs.push(first, second, failing);

		await expect(
			categories.createMany(actor, [
				{ name: "Would be kept", slug: first },
				{ name: "Would be kept too", slug: second },
				{ name: "x".repeat(NAME_COLUMN_LENGTH + 1), slug: failing },
			]),
		).rejects.toThrow();

		expect(await countSlugs(first)).toBe(0);
		expect(await countSlugs(second)).toBe(0);
	});
});
