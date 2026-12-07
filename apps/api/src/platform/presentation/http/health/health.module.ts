import { HealthProbesModule, type ModuleHealthIndicator } from "@kit/health";
import { type DynamicModule, Module } from "@nestjs/common";

import { DatabaseSafetyModule } from "../../../infrastructure/database/database-safety.module";
import { GracefulShutdownService } from "../../../infrastructure/lifecycle/graceful-shutdown.service";
import { PrismaModule } from "../../../../prisma/prisma.module";
import { PrismaService } from "../../../../prisma/prisma.service";

import { HealthController } from "./health.controller";
import { moduleHealthIndicatorsFactory } from "./module-health-indicators.provider";
import { VersionController } from "./version.controller";

/**
 * The database probe `@kit/health` pings: one `SELECT 1` (a rejection counts as down; the kit bounds it with its
 * probe timeout).
 *
 * **How to use:** the `database` factory of `HealthProbesModule.forRoot`.
 * **Where to use:** this module only.
 * **Design:** Adapter — Prisma shaped as the kit's `ModuleHealthIndicator` port (DIP).
 */
export function prismaDatabaseProbe(prisma: PrismaService): ModuleHealthIndicator {
	return {
		isHealthy: async (): Promise<boolean> => {
			await prisma.$queryRaw`SELECT 1`;
			return true;
		},
	};
}

/** `@kit/health`'s service, over Prisma and the app's registered indicators. */
const healthProbes: DynamicModule = HealthProbesModule.forRoot({
	imports: [PrismaModule, DatabaseSafetyModule],
	database: { useFactory: prismaDatabaseProbe, inject: [PrismaService] },
	indicators: moduleHealthIndicatorsFactory,
});

/**
 * The health routes (the controllers stay here: their auth, throttling and paths are the app's) and the graceful
 * shutdown that flips readiness. `HealthService` comes from `@kit/health` and is re-exported for the bootstrap.
 */
@Module({
	imports: [healthProbes],
	controllers: [HealthController, VersionController],
	providers: [GracefulShutdownService],
	exports: [healthProbes],
})
export class HealthModule {}
