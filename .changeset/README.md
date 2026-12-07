# Changesets

Release notes and versions for the public kit packages (`@kit/*`, `packages/` folders whose name starts with the
public scope in `tooling.config.ts`). Decision record: `docs/history/PLAN-2026-11-22-nest-packages.md` §3 and §6.

| Setting | Why |
|---|---|
| `"fixed": [["@kit/*"]]` | One version for every kit package. Products upgrade the set together, as with NestJS itself |
| `"ignore": ["@workspace/*"]` | The private workspace packages and apps are never released |
| `"privatePackages": { "version": true, "tag": false }` | Every kit package stays `"private": true` until the first publish (decision P4), yet its version and changelog still move |
| `"access": "restricted"` | Nothing is published from this repository. The first publish happens from the packages repository after the split (phase 7), on the owner's go |

Add a changeset with every change to a kit package:

```bash
pnpm changeset
```

`pnpm changeset status` lists what the next version would release. There is no release workflow and no npm token
in this repository, on purpose.
