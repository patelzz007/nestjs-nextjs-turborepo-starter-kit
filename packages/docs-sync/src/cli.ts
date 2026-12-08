#!/usr/bin/env node
// `pnpm docs:pull` runs one Notion → Git sync; `pnpm docs:pull report` tells the platform how it went (ADR 084, the
// optional mode where Notion owns the docs; by default Git owns them and `pnpm docs:sync` mirrors Git → Notion, ADR 104). What each
// subcommand does is in sync-command.ts; this entry only names the repository and sets the exit code.

import path from "node:path";

import { liveSyncCommandDependencies, SyncCommand } from "./sync-command.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

process.exitCode = await new SyncCommand(liveSyncCommandDependencies(REPO_ROOT)).execute(process.argv.slice(2));
