// ============================================
// cache-invalidation.ts — one invalidation, as every instance hears it
// ============================================
// Design: Message contract (a Zod schema — the wire is a trust boundary) + Observer port (`CacheInvalidationSource`).

import { z } from "zod";

/** One invalidation, broadcast to every instance: some keys, one tag, or the whole cache. */
export const CacheInvalidationMessageSchema = z.object({
	origin: z.string(),
	name: z.string(),
	keys: z.array(z.string()).optional(),
	tag: z.string().optional(),
	all: z.boolean().optional(),
});

/** One invalidation, broadcast to every instance. */
export type CacheInvalidationMessage = z.output<typeof CacheInvalidationMessageSchema>;

/** Lets the cache hear other instances' invalidations (`TieredAppCache.listen`). */
export interface CacheInvalidationSource {
	onMessage(handler: (message: CacheInvalidationMessage) => void): void;
}
