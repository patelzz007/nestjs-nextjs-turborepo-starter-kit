// @kit/cache/contracts — Zod schemas only: no Node, Redis or framework code, so web and mobile can import this entry
// (an admin page lists each cache's scope and tier).
import { z } from "zod";

/** Who a cached value belongs to: one tenant, one user, or the whole platform. */
export const CacheScopeSchema = z.enum(["tenant", "user", "platform"]);

/** Where a cache keeps its values: this process, the shared store (Redis), or this process in front of the shared store. */
export const CacheTierSchema = z.enum(["local", "shared", "two-tier"]);

/** Who a cached value belongs to. */
export type CacheScope = z.output<typeof CacheScopeSchema>;

/** Where a cache keeps its values. */
export type CacheTier = z.output<typeof CacheTierSchema>;
