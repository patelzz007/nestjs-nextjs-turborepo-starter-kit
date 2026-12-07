// Row-level security plumbing for Postgres: the RLS context bound to a product's allowlist of RLS-bypassing
// operations (async-local, fail closed), the session variables the policies read, the pool that runs every
// checkout as the restricted runtime role, and the transaction runner that stamps each transaction's session.
// Node only (`node:async_hooks`, `pg`).
export { BaseRepository } from "./persistence/base.repository";
export type { CascadeRestoreParentArgs, CascadeSoftDeleteMutationArgs, CascadeSoftDeletePorts } from "./persistence/cascade-soft-delete";
export {
	boundedCount,
	fetchListPage,
	fetchOffsetListPage,
	fetchSegmentedPage,
	keysetPagePosition,
	mapListResult,
	toPaginatedServiceResult,
	type KeysetPagePosition,
	type ListPageRequest,
	type ListPageSpec,
	type OffsetListPageSpec,
} from "./persistence/list-page";
export {
	defineKeyset,
	MALFORMED_CURSOR_MESSAGE,
	timestampIdKeyset,
	TimestampIdPositionSchema,
	type KeysetDefinition,
	type ListKeyset,
	type TimestampIdPosition,
} from "./persistence/list-query/keyset-cursor";
export { buildListOrder, type ListOrder, type ListOrderOptions, type SortColumns } from "./persistence/list-query/list-order";
export {
	fieldWhere,
	toPrismaBooleanFilter,
	toPrismaComparableFilter,
	toPrismaEqualityFilter,
	toPrismaNullableBooleanFilter,
	toPrismaNullableComparableFilter,
	toPrismaNullableEqualityFilter,
	toPrismaNullableStringFilter,
	toPrismaStringFilter,
	type PrismaBooleanFilter,
	type PrismaComparableFilter,
	type PrismaEqualityFilter,
	type PrismaNullableBooleanFilter,
	type PrismaNullableComparableFilter,
	type PrismaNullableEqualityFilter,
	type PrismaNullableStringFilter,
	type PrismaStringFilter,
} from "./persistence/list-query/prisma-filter";
export { MinorUnitsOverflowError, minorUnitsToNumber } from "./persistence/minor-units";
export {
	ConcurrentModificationError,
	CursorPaginationUnsupportedError,
	InvalidListCursorError,
	RepositoryMisconfiguredError,
	ResourceNotFoundError,
} from "./persistence/persistence.errors";
export {
	runInRepositoryTransaction,
	type BaseRepositoryOptions,
	type PrismaModelDelegate,
	type PrismaModelDelegateSelector,
	type RepositoryDb,
	type RepositoryListResult,
	type RepositoryPorts,
	type TransactionalClient,
} from "./persistence/types";
export { MissingTenantContextError } from "./rls/missing-tenant-context.error";
export {
	defineRlsContext,
	rlsSessionVariables,
	type AnonymousRlsContext,
	type ApiKeyRlsContext,
	type RlsContext,
	type RlsContextModel,
	type RlsSessionVariables,
	type SystemOperationRegistry,
	type SystemRlsContext,
	type UserRlsContext,
} from "./rls/rls-context";
export {
	applyRlsSession,
	checkoutError,
	DATABASE_CONNECT_TIMEOUT_MS,
	deliverCheckout,
	RlsPool,
	stampCheckout,
	type CheckedOutConnection,
	type CheckoutCallback,
	type RlsPoolConfig,
	type RlsSessionConnection,
} from "./rls/rls-pool";
export {
	applySessionVariables,
	SystemOperationAuditLevelSchema,
	TenantTransactionRunner,
	type RequestSystemOperations,
	type RlsTransactionScope,
	type SessionStatementClient,
	type SystemDatabaseContext,
	type SystemOperationAuditEntry,
	type SystemOperationAuditLevel,
	type SystemOperationAuditLogger,
	type SystemOperationCatalogue,
	type TenantDatabaseContext,
	type TenantTransactionRunnerDependencies,
	type TransactionDatabase,
	type TransactionSessionVariables,
} from "./transaction/tenant-transaction-runner";
