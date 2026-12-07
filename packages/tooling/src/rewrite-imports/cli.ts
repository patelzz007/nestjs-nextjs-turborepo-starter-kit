#!/usr/bin/env node
/**
 * `pnpm tools rewrite-imports --map <from>=<to> [--map …] <folder or file>…`
 *
 * Rewrites module specifiers (rewrite-imports.ts) in every TypeScript, JavaScript and JSON file under the given
 * folders, skipping installed and built output, and prints each file it changed. Run once per move; the diff is
 * the review.
 */
import path from "node:path";

import { rewriteImportsIn } from "./run.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");

process.exitCode = rewriteImportsIn(REPO_ROOT, process.argv.slice(2));
