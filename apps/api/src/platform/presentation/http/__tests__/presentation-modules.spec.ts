import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";

import { LogsModule } from "../../../infrastructure/logging/logs.module";
import { HealthModule } from "../health/health.module";
import { HealthService, MODULE_HEALTH_INDICATORS } from "../health/health.service";
import { ActorContextFactory } from "../security/actor-context.factory";
import { ActorContextSecurityModule } from "../security/actor-context-security.module";
import { CookieConfigService } from "../security/cookies/cookie.config";
import { HttpSecurityModule } from "../security/http-security.module";

describe("platform presentation modules", () => {
	it("wire the actor factory, the auth cookie configuration and the health service from their own imports", async () => {
		// LogsModule is global and imported once by AppModule, as in production. The module health indicators
		// come from every context module (registeredModuleHealthIndicators has its own spec), so none are registered here.
		const moduleRef = await Test.createTestingModule({ imports: [LogsModule, ActorContextSecurityModule, HttpSecurityModule, HealthModule] })
			.overrideProvider(MODULE_HEALTH_INDICATORS)
			.useValue([])
			.compile();

		expect(moduleRef.get(ActorContextFactory)).toBeInstanceOf(ActorContextFactory);
		expect(moduleRef.get(CookieConfigService)).toBeInstanceOf(CookieConfigService);
		expect(moduleRef.get(HealthService)).toBeInstanceOf(HealthService);
		await moduleRef.close();
	});
});
