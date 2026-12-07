#!/usr/bin/env node
/**
 * `pnpm tools scaffold-package <name> [--nestjs] [--contracts]`
 *
 * Writes a new public kit package (scaffold-package.ts) into the public packages folder of `tooling.config.ts`,
 * with versions taken from the repository's own manifests and the licence from the shared config package.
 * Refuses to touch an existing folder.
 */
import path from "node:path";

import { settings } from "../shared/settings.ts";
import { scaffoldPackageIn } from "./run.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");

process.exitCode = scaffoldPackageIn(REPO_ROOT, { scope: settings.publicPackages.scope, folder: settings.publicPackages.folder }, process.argv.slice(2));
