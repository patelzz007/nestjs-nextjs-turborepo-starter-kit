// The lock port (`IdempotencyKeyLocks`) is @kit/idempotency's (ADR 061); the injection token is the API's.

/** Injection token of the ledger's key locks (the Postgres advisory locks in production, an in-memory fake in tests). */
export const IDEMPOTENCY_KEY_LOCKS = Symbol("IDEMPOTENCY_KEY_LOCKS");
