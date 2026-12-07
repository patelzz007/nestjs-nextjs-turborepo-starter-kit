/** Encrypts push device tokens at rest (`NOTIFICATIONS_ENCRYPTION_KEYS`): `@kit/push`'s port. */
export type { PushTokenCipher } from "@kit/push";

export const PUSH_TOKEN_CIPHER = Symbol("PUSH_TOKEN_CIPHER");
