import { composeConfigs } from "@kit/config/oxlint/compose";
import { publicPackageConfig } from "@kit/config/oxlint/package";

/**
 * @kit/messaging: the public package preset (boundary R1, R2, R14 and the design-documentation rule, decision E7).
 *
 * Its Nest modules are dynamic (`register…Module(options)` builds the providers at run time), so the NestJS preset's
 * static "injectable is provided" scan cannot see them, and each module class is an empty `@Module({})`. The
 * empty-class rule stays on, with its own `allowWithDecorator` option: only a decorated class may be empty (the
 * package's earlier config turned the rule off for src/nest altogether).
 */
export default composeConfigs(publicPackageConfig, {
	overrides: [{ files: ["src/nest/**/*.ts"], rules: { "typescript/no-extraneous-class": ["error", { allowWithDecorator: true }] } }],
});
