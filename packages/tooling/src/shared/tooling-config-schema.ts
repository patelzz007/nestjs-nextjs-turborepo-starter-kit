import { z } from "zod";

const PortSchema = z.number().int().min(1).max(65_535);
const FolderSchema = z.string().min(1);
/** An npm scope with its slash: `@kit/`. */
const PACKAGE_SCOPE = /^@[a-z0-9][a-z0-9-]*\/$/u;

const ToolSchema = z.object({ name: z.string().min(1), group: z.string().min(1), description: z.string().min(1), command: z.string().min(1) }).strict();

const DeployAppSchema = z.object({ app: z.string().min(1), workspace: z.string().min(1), port: PortSchema, healthPath: z.string().min(1) }).strict();

/** One prefix as this repository writes it, and as the sister repository writes it. */
const KitMappingSchema = z.object({ from: z.string().min(1), to: z.string().min(1) }).strict();

/**
 * A kit this repository keeps identical with a sister repository: where each folder (or one relocated file) lives
 * there, how that repository writes its import specifiers, and the route its docs link the showcase under. Each list
 * is most specific first.
 */
const KitPairSchema = z
	.object({ name: z.string().min(1), paths: z.array(KitMappingSchema).min(1), specifiers: z.array(KitMappingSchema), links: z.array(KitMappingSchema) })
	.strict();

/**
 * The shape of the repository's `tooling.config.ts`: every app name, port and path the tools need. The tools
 * themselves hold none of these, so a product built from this starter changes that one file, not tool code.
 */
export const ToolingConfigSchema = z
	.object({
		/** The file holding the project's name, read by the identity and CI-env tools. */
		projectFile: FolderSchema,
		workspaces: z.record(z.string(), z.string().min(1)),
		folders: z.record(z.string(), FolderSchema),
		ports: z.record(z.string(), PortSchema),
		nextApps: z.array(z.string().min(1)).min(1),
		budgets: z.object({ bundle: FolderSchema, load: FolderSchema, mobileStartup: FolderSchema }).strict(),
		artifacts: z.object({ ci: FolderSchema, devTiming: FolderSchema, logs: FolderSchema, playwright: FolderSchema }).strict(),
		migrations: z.object({ directory: FolderSchema, baselineFile: FolderSchema }).strict(),
		/**
		 * The generated security SQL (ADR 089): the paths it is generated from (a trailing `/` is a whole folder) and the
		 * workspace script that proves the committed SQL matches them. The pre-commit hook runs it when one is staged.
		 */
		securitySql: z.object({ inputs: z.array(FolderSchema).min(1), workspace: z.string().min(1), checkScript: z.string().min(1) }).strict(),
		envExampleFiles: z.array(FolderSchema).min(1),
		testPlacementWorkspaces: z.array(FolderSchema).min(1),
		deploy: z.object({ apps: z.array(DeployAppSchema).min(1), pm2Ecosystem: FolderSchema }).strict(),
		/**
		 * The public packages (packages plan §3): their npm scope, the private scope they may never depend on (R1), and
		 * the folder they live in. `pnpm tools scaffold-package` writes new ones there; a repository guard checks them.
		 */
		publicPackages: z.object({ scope: z.string().regex(PACKAGE_SCOPE), privateScope: z.string().regex(PACKAGE_SCOPE), folder: FolderSchema }).strict(),
		/** The kits `kit:compare` checks against their copies: the web kit against `nextjs-admin-dashboard-layout`. */
		kitPairs: z.object({ web: KitPairSchema }).strict(),
		tools: z.array(ToolSchema).min(1),
	})
	.strict();

/** The repository's tooling settings. */
export type ToolingConfig = z.output<typeof ToolingConfigSchema>;
