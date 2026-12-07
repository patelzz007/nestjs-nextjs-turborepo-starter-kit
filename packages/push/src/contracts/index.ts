import { z } from "zod";

// The browser-safe part of @kit/push (Zod only): the push-platform vocabulary. The product's contracts re-export it, so
// web, admin, merchant and mobile import only this entry, never the senders.

/**
 * The two native push platforms a device registers for.
 *
 * **How to use:** `PushPlatformSchema.parse(row.platform)`; the type is `PushPlatform`.
 * **Where to use:** wire contracts and persistence mappers that read a stored platform; the sender port uses the type.
 * **Design:** one source of the value set (DRY); OCP — a third platform is one more enum member and one more
 * `PlatformPushSender`.
 */
export const PushPlatformSchema = z.enum(["IOS", "ANDROID"]);

/** `"IOS" | "ANDROID"`, derived from {@link PushPlatformSchema}. */
export type PushPlatform = z.infer<typeof PushPlatformSchema>;
