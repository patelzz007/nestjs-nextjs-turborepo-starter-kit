// Zod schemas only: no Node, NestJS or framework code, so web and mobile can import this entry (R8).
import { z } from "zod";

/** Object-storage backend of a deployment or a stored object. */
export const StorageProviderSchema = z.enum(["local", "s3", "firebase"]);

export type StorageProvider = z.output<typeof StorageProviderSchema>;

/** Provider-neutral pointer to a stored object. */
export const StorageObjectLocatorSchema = z
	.object({
		provider: StorageProviderSchema,
		container: z.string().min(1),
		path: z.string().min(1),
		revision: z.string().nullable().optional(),
	})
	.strict();

export type StorageObjectLocator = z.output<typeof StorageObjectLocatorSchema>;
