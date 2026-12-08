---
title: "ADR 104: Git Owns the Docs; Notion Mirrors Them"
description: The Markdown in docs/ is the source of truth for the engineering documentation. `pnpm docs:sync` mirrors it to Notion, matching existing pages and refusing to overwrite anything edited in Notion since the last mirror. The Notion → Git pull of ADR 084 stays as an optional mode, switched off here. Supersedes ADR 084's ownership decision.
order: 234
author: Platform Team
category: Architecture decisions
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/adr/104-git-owns-the-docs-notion-mirrors-them.webp
tags:
  - adr
  - docs
  - notion
  - publishing
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implemented |
| Validity | Current |
| Supersedes | [ADR 084](084-docs-sync-sources.md) (in part) |
| Superseded by | — |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Status

Accepted (2026-12-08, the owner's decision D-1 in
[the documentation overhaul](../documentation-overhaul/PROPOSED-STRUCTURE.md)). Built: the mirror, the guard change
and the removal of the Notion source header from 215 pages. **Not yet run against Notion:** the first
`pnpm docs:sync --dry-run` is the owner's, with the write token.

Supersedes [ADR 084](084-docs-sync-sources.md) on **who owns the docs**. ADR 084's engine, source seam, folder-tree
addresses, three dates and run reporting stay, as the optional Notion → Git mode described below.

## Context

Under ADR 084, Notion owned 215 of the pages in `docs/`: each carried a `source:` front-matter block and an
"Edit it at the source" banner, and CI's Docs guard refused any pull request that edited one by hand. That inverted
the model the owner wants: engineering docs change in the same pull request as the code they describe, are reviewed
with it, and are checked by CI. In practice it meant the RabbitMQ removal and the repository-engine removal of
2026-12-08 could not correct 13 and more pages, because the fix had to be made in Notion first.

## Decision

1. **Git owns** every page in `docs/`. A page is changed by a pull request, in the same change as the code it
   describes, and CI checks it (links, front matter, the docs site build).
2. **Notion is a mirror.** `pnpm docs:sync` (`packages/docs-sync`, `mirror-repo-docs.ts`) writes the repository's
   pages to Notion's Docs Published and Blog Published databases:
   - it matches each file to its Notion page by its own manifest (`docs/notion-sync/manifest.json`), then the pull's
     manifest (`docs/sync/manifest.json`, the 239 pages pulled before), then the page's address in Notion's folder
     tree, so existing pages are updated and never duplicated;
   - it creates missing folders and pages, rewrites a page only when its file changed, and moves the page of a deleted
     file to Notion's trash (restorable for 30 days);
   - **it never overwrites unseen work:** a page edited in Notion after the mirror (or the pull) last saw it, or a page
     at the same address that was never mirrored, is refused and listed. `--force` overwrites, after a person has
     copied anything worth keeping into Git. Notion keeps edit times to the minute, so an edit made in the same minute
     as a mirror write is not seen;
   - `--dry-run` prints the plan and writes nothing; the manifest is saved after every page, so a stopped run resumes.
3. **The Notion → Git pull stays as an optional mode** (`pnpm docs:pull`, `.github/workflows/docs-sync.yml`, the
   API's `docs-publishing` context and the admin Docs sync page) for a product that prefers to write in Notion. It is
   switched on only by the repository variable `DOCS_SYNC_ENABLED=true`, which also turns the Docs guard's "a
   generated file is not edited by hand" check back on. This repository leaves it unset.
4. Pages no longer carry the `source:` block or the banner. `docs/sync/manifest.json` and `redirects.json` stay as
   history and as the mirror's first match.

## Consequences

- Docs are fixed in the pull request that makes them wrong; agents and people edit one copy.
- Notion is only as fresh as the last `pnpm docs:sync`. Someone has to run it (by hand today; a CI job later, if
  wanted, with the write token as a secret).
- Edits made in Notion are not lost silently: the mirror refuses to overwrite them until a person decides.
- `DOCS_SYNC_ENABLED` must stay unset in this repository: switched on, the pull would overwrite Git with Notion's copy
  every 15 minutes.
