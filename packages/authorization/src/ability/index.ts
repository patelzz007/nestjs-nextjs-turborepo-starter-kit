// @kit/authorization/ability — the projection of a session's capabilities into ability rules an app's `<Can>` reads
// (plain `{ action, subject }` rules; CASL itself stays in the apps): never a second policy engine.

export { abilityAllowsCapability, abilityRules, type AbilityRule, type CapabilityProjection, type PermissionChecker } from "./ability-projection";
