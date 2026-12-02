import { Logger } from "@nestjs/common";

import type { CacheMemoryStats } from "../../src/platform/application/ports/app-cache.port";
import { TieredAppCache } from "../../src/platform/infrastructure/cache/tiered-app-cache";
import { RedisNamespace } from "../../src/platform/infrastructure/redis/redis-namespace";

/** The real cache of ADR 072 without Redis: every tier answers from this process, as on a single local API. */
export function localAppCache(now?: () => number): TieredAppCache {
	return new TieredAppCache({ namespace: new RedisNamespace("test"), client: null, cipher: null, logger: new Logger("AppCache"), ...(now === undefined ? {} : { now }) });
}

/** The local cache, reporting a fixed Redis memory reading (`null`: no Redis) and recording each tenant flush. */
export class ReportingLocalAppCache extends TieredAppCache {
	public readonly flushedTenants: string[] = [];

	public constructor(
		private readonly reading: CacheMemoryStats | null,
		now: () => number,
	) {
		super({ namespace: new RedisNamespace("test"), client: null, cipher: null, logger: new Logger("AppCache"), now });
	}

	public override memory(): Promise<CacheMemoryStats | null> {
		return Promise.resolve(this.reading);
	}

	public override async flushTenant(tenantId: string): Promise<void> {
		this.flushedTenants.push(tenantId);
		await super.flushTenant(tenantId);
	}
}
