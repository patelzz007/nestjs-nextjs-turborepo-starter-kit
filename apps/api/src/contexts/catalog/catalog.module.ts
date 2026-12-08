import { Module } from "@nestjs/common";

import { UnitOfWorkModule } from "../../platform/infrastructure/unit-of-work/unit-of-work.module";
import { PrismaModule } from "../../prisma/prisma.module";
import { FilesModule } from "../files/public-api";
import { ProductApplicationService } from "./application/services/product.application-service";
import { SampleCategoryApplicationService } from "./application/services/sample-category.application-service";
import { CatalogFileRegistrations } from "./infrastructure/persistence/catalog-file-registrations";
import { PrismaProductService } from "./infrastructure/persistence/prisma-product.service";
import { PrismaSampleCategoryService } from "./infrastructure/persistence/prisma-sample-category.service";
import { ProductController } from "./presentation/http/product.controller";
import { SampleCategoryController } from "./presentation/http/sample-category.controller";

/**
 * The catalog: products and sample categories, the golden CRUD example (controller → use-case port → Prisma adapter
 * in the RLS transaction). Each port is an abstract class bound to its Prisma adapter with `useExisting`; the adapters
 * inject `PlatformTransactions` from `UnitOfWorkModule`, so no context-specific unit of work, scope, Symbol token or
 * factory is wired here. `CatalogFileRegistrations` binds product images to the files context.
 *
 * Principle: a Nest module as the composition root of one bounded context (dependency inversion at the edge).
 */
@Module({
	imports: [PrismaModule, UnitOfWorkModule, FilesModule],
	controllers: [ProductController, SampleCategoryController],
	providers: [
		PrismaProductService,
		PrismaSampleCategoryService,
		{ provide: ProductApplicationService, useExisting: PrismaProductService },
		{ provide: SampleCategoryApplicationService, useExisting: PrismaSampleCategoryService },
		CatalogFileRegistrations,
	],
	exports: [ProductApplicationService, SampleCategoryApplicationService],
})
export class CatalogModule {}
