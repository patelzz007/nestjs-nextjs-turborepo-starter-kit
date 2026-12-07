import { composeConfigs } from "@kit/config/oxlint/compose";
import { publicPackageConfig } from "@kit/config/oxlint/package";

/**
 * @kit/rate-limit: the public package preset (boundary R1, R2, R14 and the design-documentation rule, decision E7).
 *
 * Its Nest module is dynamic (`ThrottlerStorageModule.forPolicies(policies)` builds the providers at run time), so the
 * module class holds only that static builder. As in @kit/messaging, the empty-class rule stays on with its own
 * `allowWithDecorator` option for `src/nest`: only a decorated class may be empty or static-only.
 */
export default composeConfigs(publicPackageConfig, {
	overrides: [{ files: ["src/nest/**/*.ts"], rules: { "typescript/no-extraneous-class": ["error", { allowWithDecorator: true }] } }],
});
