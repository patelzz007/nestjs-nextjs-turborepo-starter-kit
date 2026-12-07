// Zod schemas only: no Node, NestJS or framework code, so web and mobile can import this entry (R8).
import { z } from "zod";

/** How a policy counts: a rolling window, a steady rate with a burst (GCRA), or how many run at once. */
export const RateLimitAlgorithmSchema = z.enum(["sliding-window", "token-bucket", "concurrency"]);
export type RateLimitAlgorithm = z.output<typeof RateLimitAlgorithmSchema>;

/** Who or what a policy counts. A `destination` id is always a SHA-256 of the normalised address, never the address. */
export const RateLimitSubjectKindSchema = z.enum(["ip", "principal", "tenant", "apiKey", "destination"]);
export type RateLimitSubjectKind = z.output<typeof RateLimitSubjectKindSchema>;
