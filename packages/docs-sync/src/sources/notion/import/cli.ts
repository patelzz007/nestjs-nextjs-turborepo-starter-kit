#!/usr/bin/env node
// The one-time Notion setup and import (ADR 084): `pnpm docs:notion:setup`, `docs:notion:layout`, `docs:import` and
// `docs:notion:drop`. What each subcommand does is in import-command.ts; this entry only names the repository.

import path from "node:path";

import { ImportCommand, liveImportCommandDependencies } from "./import-command.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../../..");

await new ImportCommand(liveImportCommandDependencies(REPO_ROOT)).execute(process.argv.slice(2));
