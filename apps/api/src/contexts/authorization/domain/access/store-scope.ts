// ============================================
// domain/access/store-scope.ts — which stores a membership or a grant reaches (ADR 067)
// ============================================
// `@kit/authorization`'s immutable value object: callers ask `covers()` / `includes()`, so "all stores", "these
// stores" and "no stores" are decided in exactly one place.
export { StoreScope } from "@kit/authorization";
