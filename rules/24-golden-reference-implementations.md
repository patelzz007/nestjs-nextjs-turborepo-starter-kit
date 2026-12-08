# 24 — Golden Reference Implementations

AI agents and juniors pattern-match on concrete code far more reliably than on prose. **Copy the live files below.** The snippets further down show the shape of a contract and a feature; where they disagree with the live files, the live files win.

## Live references (catalog and rewards)

| What | Copy |
|---|---|
| Context layout | `apps/api/src/contexts/README.md` |
| Simple CRUD use-case port (abstract class = contract + injection token, actor first) | `apps/api/src/contexts/catalog/application/services/product.application-service.ts` and `sample-category.application-service.ts` |
| Controller that keeps the existing route decorators and passes `@CurrentActor()` | `apps/api/src/contexts/catalog/presentation/http/product.controller.ts` |
| Prisma adapter: plain Prisma calls in `PlatformTransactions` (404 vs 409, soft delete, all-or-nothing batches), bound with `useExisting` (no repository engine, scope factory or token; 2026-12-08) | `apps/api/src/contexts/catalog/infrastructure/persistence/prisma-product.service.ts`, `product.prisma.ts` (row mapper + list whitelist) and `catalog.module.ts` |
| Cron → audited system command without a bus (`SystemCommandDispatcher.run`, 2026-12-08) | `apps/api/src/contexts/audit/presentation/jobs/audit-record-retention.cron.ts` and `audit/application/services/audit-retention.service.ts` |
| Aggregate, status machine, concurrency token | `apps/api/src/contexts/rewards/domain/aggregates/reward.aggregate.ts` |
| Plain repository for an aggregate (no base class; compare-and-set saves) | `apps/api/src/contexts/rewards/infrastructure/persistence/prisma-reward.repository.ts` |

Rewards still dispatches its commands through the bus until its step 6 sub-step lands
(`docs/architecture-simplification/implementation.md`); copy its aggregate and repository, not its
`application/commands/` folders (ADR 101).

Which of those two styles a new use case uses is the tree in `rules/23-quick-reference-decision-trees.md`.

---

## 1. Shared contract (`packages/shared/src/contexts/rewards/schemas/reward.ts`)

```ts
import { z } from 'zod';

export const RewardIdSchema = z.uuid().brand<'RewardId'>();
export type RewardId = z.infer<typeof RewardIdSchema>;

export const RewardStatusSchema = z.enum(['draft', 'published', 'archived']);
export type RewardStatus = z.infer<typeof RewardStatusSchema>;

export const REWARD_NAME_MAX_LENGTH = 120;
export const REWARD_POINTS_MAX = 1_000_000;

// A RESPONSE schema: open (no `.strict()`) — the API strips unknown keys with it and clients
// ignore fields added later (ADR 022). Epoch-ms numbers, never Date / bigint.
export const RewardSchema = z.object({
  id: RewardIdSchema,
  tenantId: z.uuid(),
  name: z.string().min(1, 'Name is required').max(REWARD_NAME_MAX_LENGTH),
  pointsCost: z.number().int().positive().max(REWARD_POINTS_MAX),
  status: RewardStatusSchema,
  createdAtEpochMs: z.number().int().positive(),
});
export type Reward = z.infer<typeof RewardSchema>;

// A REQUEST schema derived from it: strict again — unknown keys are a caller bug.
export const CreateRewardSchema = RewardSchema.pick({ name: true, pointsCost: true }).strict();
export type CreateRewardDto = z.infer<typeof CreateRewardSchema>;

// The ONE list grammar (docs/technical/api/list-queries.md): page/limit/cursor, sort=-createdAt,name,
// filter[field][op]=value, search — whitelists declared once, here.
export const rewardListQuery = defineListQuery({
  sortable: ['createdAt', 'pointsCost', 'name'],
  defaultSort: [{ field: 'createdAt', direction: 'desc' }],
  filter: {
    status: listFilter.enumeration(RewardStatusSchema, { eq: true, in: true }),
    pointsCost: listFilter.number({ gte: true, lte: true }),
  },
  params: { search: ListSearchSchema },
});
export const RewardListQuerySchema = rewardListQuery.schema;
export type RewardListQuery = z.infer<typeof RewardListQuerySchema>;
export type RewardListSortField = (typeof rewardListQuery.sortable)[number];

// The route contract: method + path + input + RESPONSE, shared by the API and the typed client.
export const rewardContract = {
  list: defineContract({ method: 'GET', path: apiRoutes.rewards.list, input: RewardListQuerySchema, response: paginatedResponse(RewardSchema) }),
  publish: defineContract({ method: 'POST', path: apiRoutes.rewards.publish, input: z.object({ id: RewardIdSchema }).strict(), response: singleResponse(RewardSchema) }),
};
```

Why it looks like this: branded ID (no mixing IDs), named constants (no magic numbers), `.max()` bounds (server-enforced), allowlisted sort fields and per-field filter operators, bounded `limit`, an open response schema next to strict request schemas, and one contract leaf per route feeding API validation, API response enforcement, the typed client, Swagger and the exported `docs/generated/openapi.json`.

---

## 2. Prisma model (`apps/api/prisma/schema.prisma`)

```prisma
/// @extends BaseModel
model Reward {
  tenantId String
  name           String
  pointsCost     Int
  status         RewardStatus @default(DRAFT)
  version        Int          @default(0)

  @@index([tenantId, isDeleted, status, createdAt])
}

enum RewardStatus {
  DRAFT
  PUBLISHED
  ARCHIVED
}
```

`id` (UUID v7), `createdAt`/`updatedAt` (epoch ms), `createdBy`/`updatedBy` and the soft-delete fields come from `BaseModel` — never typed by hand (`rules/08`, "The schema source and the base model"). Plus, in the same PR: the managed block `pnpm db:schema` writes into the model, the migration, and a deterministic `seed.ts` entry with fixed IDs. `version` supports optimistic locking. The composite index matches the list query's filter + sort.

---

## 3. Domain policy

```ts
export type PublishDecision =
  | { allowed: true }
  | { allowed: false; reason: 'already_published' | 'archived' | 'missing_name' };

export class RewardPublishPolicy {
  public canPublish(reward: Reward): PublishDecision {
    if (reward.status === 'published') return { allowed: false, reason: 'already_published' };
    if (reward.status === 'archived') return { allowed: false, reason: 'archived' };
    if (reward.name.trim().length === 0) return { allowed: false, reason: 'missing_name' };
    return { allowed: true };
  }
}
```

Test file (mandatory, even though this is "just a few ifs"):

```ts
describe('RewardPublishPolicy', () => {
  const policy = new RewardPublishPolicy();
  it('allows publishing a draft reward', () => {
    expect(policy.canPublish(buildReward({ status: 'draft' }))).toEqual({ allowed: true });
  });
  it('rejects an already published reward', () => {
    expect(policy.canPublish(buildReward({ status: 'published' }))).toEqual({ allowed: false, reason: 'already_published' });
  });
  it('rejects an archived reward', () => {
    expect(policy.canPublish(buildReward({ status: 'archived' }))).toEqual({ allowed: false, reason: 'archived' });
  });
  it('rejects a reward whose name is only whitespace', () => {
    expect(policy.canPublish(buildReward({ name: '   ' }))).toEqual({ allowed: false, reason: 'missing_name' });
  });
});
```

---

## 4. Repository (race-safe write, soft-delete aware, no N+1)

```ts
const REWARD_SORT_COLUMNS: SortColumns<RewardListSortField, Prisma.RewardOrderByWithRelationInput> = {
  createdAt: (direction) => ({ createdAt: direction }),
  pointsCost: (direction) => ({ pointsCost: direction }),
  name: (direction) => ({ name: direction }),
};

const REWARD_LIST_KEYSET = timestampIdKeyset<PrismaRewardRow, Prisma.RewardWhereInput>(
  (row) => ({ at: Number(row.createdAt), id: row.id }),
  ({ at, id }) => ({ OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: id } }] }),
);

// A plain class implementing the context's own interface, bound to one transaction client.
// There is NO generic base repository (deleted 2026-12-08, ADR 102); a CRUD-only resource
// would not have a repository at all (see catalog).
export class PrismaRewardsRepository implements RewardsRepository {
  public constructor(private readonly prisma: Prisma.TransactionClient) {}

  public async findById(id: RewardId, tenantId: string): Promise<Reward | null> {
    const row = await this.prisma.reward.findFirst({
      where: { id, tenantId, isDeleted: false }, // tenant boundary is visible in the query
    });
    return row ? toReward(row) : null;
  }

  public async list(tenantId: string, query: RewardListQuery): Promise<RepositoryListResult<Reward>> {
    const result = await fetchListPage(query, {
      // tenant scope is an argument, never a client filter; every API field maps to ONE explicit column
      where: {
        AND: [
          { tenantId, isDeleted: false },
          ...fieldWhere(toPrismaEqualityFilter(query.filter?.status), (status) => ({ status })),
          ...fieldWhere(toPrismaComparableFilter(query.filter?.pointsCost), (pointsCost) => ({ pointsCost })),
          ...(query.search !== undefined ? [{ name: { contains: query.search, mode: 'insensitive' } }] : []),
        ],
      },
      // whitelisted sort → columns, with the `id` tie-breaker appended so pages are stable
      order: buildListOrder(rewardListQuery.resolveSort(query.sort), { columns: REWARD_SORT_COLUMNS, tieBreaker: (direction) => ({ id: direction }) }),
      keyset: REWARD_LIST_KEYSET, // createdAt desc, id desc — the default order
      and: (left, right) => ({ AND: [left, right] }),
      count: (where) => this.prisma.reward.count({ where }),
      findMany: (args) => this.prisma.reward.findMany(args), // take bounded by the schema's limit max (100)
    });
    return mapListResult(result, toReward);
  }

  public async publish(id: RewardId, tenantId: string): Promise<Reward> {
    // Atomic conditional update: only succeeds if the reward is STILL a draft
    // at the instant this statement runs. Two concurrent publishes cannot both win.
    const result = await this.prisma.reward.updateMany({
      where: { id, tenantId, status: 'DRAFT', isDeleted: false },
      data: { status: 'PUBLISHED', version: { increment: 1 } },
    });
    if (result.count === 0) throw new RewardNotPublishableError(id);
    const reward = await this.findById(id, tenantId);
    if (!reward) throw new RewardNotFoundError(id);
    return reward;
  }

  public async softDelete(id: RewardId, tenantId: string, deletedBy: string): Promise<void> {
    const result = await this.prisma.reward.updateMany({
      where: { id, tenantId, isDeleted: false },
      data: { isDeleted: true, deletedAt: new Date(), deletedBy },
    });
    if (result.count === 0) throw new RewardNotFoundError(id);
  }
  // No hard-delete method exists: soft delete is the only delete path.
}

// The row mapper is a plain function beside the repository (reward.mapper.ts), not an inherited hook.
function toReward(row: PrismaRewardRow): Reward {
  return RewardSchema.parse(mapRow(row));
}
```

---

## 5. Application service (uses outbox, not direct publish)

```ts
// Called directly by the controller: no command class, handler or bus (ADR 101).
export class PublishRewardService {
  public constructor(
    private readonly policy: RewardPublishPolicy,
    private readonly outbox: OutboxWriter,
    private readonly prisma: PrismaService,
  ) {}

  public async execute(id: RewardId, user: AuthUser): Promise<Reward> {
    return this.prisma.$transaction(async (tx) => {
      const rewards = new PrismaRewardsRepository(tx); // bound to THIS transaction
      const reward = await rewards.findById(id, user.tenantId);
      if (!reward) throw new RewardNotFoundError(id);

      const decision = this.policy.canPublish(reward);
      if (!decision.allowed) throw new RewardNotEligibleError(decision.reason);

      const published = await rewards.publish(id, user.tenantId);
      await this.outbox.write(tx, { type: 'reward.published.v1', payload: { rewardId: id, tenantId: user.tenantId } });
      return published; // no Kafka call inside the transaction
    });
  }
}
```

---

## 6. Controller (thin, fully mapped authorization)

```ts
@ApiController('/rewards') // served at /api/v1/rewards, /api/v2/rewards, … (ADR 094)
@ApiTags('rewards')
export class RewardsController {
  public constructor(private readonly publishReward: PublishRewardService, private readonly listRewards: ListRewardsService) {}

  @Get()
  @UseGuards(AuthGuard, PermissionGuard(Permission.REWARD_READ))
  @ZodPaginatedResponse(RewardSchema, { description: 'One page of rewards' })
  public async list(
    @ZodListQuery(RewardListQuerySchema) query: RewardListQuery,
    @CurrentUser() user: AuthUser,
  ): Promise<PaginatedServiceResult<Reward>> {
    return this.listRewards.execute(query, user);
  }

  @Post(':id/publish')
  @UseGuards(AuthGuard, PermissionGuard(Permission.REWARD_PUBLISH), OwnershipGuard('reward', 'tenant'))
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ZodResponse(RewardSchema, { description: 'The published reward' })
  public async publish(
    @ZodParam('id', RewardIdSchema) id: RewardId,
    @CurrentUser() user: AuthUser,
  ): Promise<Reward> {
    return this.publishReward.execute(id, user);
  }
}
```

The audit-log interceptor is global, so nothing here can forget it. Every input decorator validates and documents its schema; the ONE response decorator per handler (same schema as the contract leaf) documents the success + `4XX`/`5XX` responses, sets the status, makes the global `ResponseInterceptor` strip and enforce the result, and refuses to compile if the service hands back anything that is not a `Reward` (e.g. a Prisma row with `bigint` columns). No `@ApiOkResponse`, no `@HttpCode`, no hand-written DTO class.

---

## 7. Web: smart page + dumb table + client boundary

```tsx
// apps/web/src/app/rewards/page.tsx  (SMART, server component)
export default async function RewardsPage({ searchParams }: { searchParams: Record<string, string> }): Promise<JSX.Element> {
  const query = RewardListQuerySchema.parse(searchParams);
  const { rows, total } = await getRewards(query); // response re-validated with the shared schema inside
  const tableRows = rows.map(toRewardRow);
  return <RewardsTable rows={tableRows} total={total} page={query.page} pageSize={query.pageSize} statusConfig={REWARD_STATUS_CONFIG} />;
}
```

```tsx
// packages/ui/src/components/data-table.tsx  (DUMB, generic, memoized, forwardRef where it wraps a DOM primitive)
// The kit's ONE table for records (ADR 097). Three required props, then one options object per job.
interface DataTableProps<TData> {
  data: readonly TData[];
  columns: DataTableColumns<TData>;
  getRowId: (row: TData) => string;   // rows are named by id, never by position
  status?: DataTableStatus;           // { loading, error, onRetry }
  emptyState?: DataTableEmptyState;   // copy comes from the caller — nothing hardcoded
  onRowClick?: (row: TData) => void;
  // …search, filters, sorting, paging, source, rowActions, selection, exporting, columnControls, editing, layout
}
export function DataTable<TData>(props: DataTableProps<TData>): JSX.Element { /* renders skeleton / error / empty / rows */ }
```

```ts
// apps/web/.../reward-status-config.ts — domain knowledge lives in the FEATURE, not the primitive
export const REWARD_STATUS_CONFIG: Record<RewardStatus, { label: string; variant: BadgeVariant }> = {
  draft: { label: 'Draft', variant: 'secondary' },
  published: { label: 'Published', variant: 'default' },
  archived: { label: 'Archived', variant: 'outline' },
};
```

---

## 8. Web form (same schema as the API)

```tsx
export function CreateRewardForm({ onSubmit }: { onSubmit: (dto: CreateRewardDto) => Promise<void> }): JSX.Element {
  const form = useForm({
    defaultValues: { name: '', pointsCost: 1 } satisfies CreateRewardDto,
    validators: { onChange: CreateRewardSchema },
    onSubmit: async ({ value }): Promise<void> => onSubmit(CreateRewardSchema.parse(value)),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); void form.handleSubmit(); }}>
      <form.Field name="name">
        {(field) => (
          <TextField label="Name" value={field.state.value} onChange={(e) => field.handleChange(e.target.value)}
            onBlur={field.handleBlur} error={field.state.meta.errors[0]} />
        )}
      </form.Field>
      {/* ... */}
    </form>
  );
}
```

The backend independently re-validates `CreateRewardSchema` — the client check is UX, the server check is security.

---

## 9. Reference test set for an endpoint

```ts
describe('POST /rewards/:id/publish', () => {
  it('publishes a draft reward for an authorized user in the same tenant', ...);
  it('returns 403 for a user without REWARD.PUBLISH', ...);
  it('returns 404/403 for a reward in a different tenant (tenant isolation)', ...);
  it('returns 401 when unauthenticated', ...);
  it('returns 409 when the reward is already published', ...);
  it('publishes exactly once when two requests race (concurrency)', ...);
  it('writes an outbox row in the same transaction', ...);
  it('writes an audit log entry, including on denied requests', ...);
  it('rejects a malformed id with 400', ...);
});
```

If your endpoint's test list is shorter than this, ask what you skipped.
