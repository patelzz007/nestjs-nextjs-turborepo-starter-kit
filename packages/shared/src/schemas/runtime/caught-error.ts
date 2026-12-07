// What a `catch` clause can hold, and how a log line names it, are the kit's (`@kit/core/contracts`): this vocabulary
// re-exports them for the product's browser code. The readers of vendor `{ code?, message? }` rejection objects are
// `@kit/core`'s `normalizeCaughtError` / `readCaughtErrorCode` / `readCaughtErrorMessage` (plan N-03).
export { caughtValueError, caughtValueMessage, CaughtValueSchema, type CaughtValue } from "@kit/core/contracts";
