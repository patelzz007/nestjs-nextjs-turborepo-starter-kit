import type { UiKitLabelsOverride } from "@workspace/ui/lib/labels/ui-kit-labels";

/** What a `SkeletonRegion` announces — one module constant per loading surface, so the object identity is stable. */
export type SkeletonRegionLabelsOverride = UiKitLabelsOverride<"skeletonRegion">;

// ── Route-level (loading.tsx) announcements ─────────────────────────────────

/** The `(panel)` fallback — any route without a skeleton of its own. */
export const PANEL_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading page…" };
export const DASHBOARD_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading dashboard…" };
export const ANALYTICS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading analytics…" };
export const AUDIT_LOG_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading audit log…" };
export const AUDIT_RECORD_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading audit record…" };
export const DATA_CHANGE_RECORD_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading row change…" };
export const PRODUCTS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading products…" };
export const PRODUCT_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading product…" };
export const NEW_PRODUCT_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading product form…" };
export const CATEGORIES_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading categories…" };
export const CATEGORY_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading category…" };
export const NEW_CATEGORY_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading category form…" };
export const EMAIL_TEMPLATES_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading email templates…" };
export const EMAIL_LOG_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading email log…" };
export const RECEIVED_WEBHOOKS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading received webhooks…" };
export const RECEIVED_WEBHOOK_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading received webhook…" };
export const DOCS_SYNC_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading docs sync…" };
export const GEOGRAPHY_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading geographic data…" };
export const MERCHANTS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading merchants…" };
export const MERCHANT_INVITES_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading merchant invites…" };
export const STORE_REQUESTS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading store requests…" };
export const KYB_REVIEW_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading KYB review…" };
export const PENDING_REWARDS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading pending rewards…" };
export const REWARD_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading reward…" };
export const ACCESS_CONTROL_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading access control…" };
export const USERS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading users…" };
export const USER_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading user…" };
export const MFA_RECOVERY_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading MFA recovery requests…" };
export const SUPPORT_ACCESS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading support access…" };
export const PROFILE_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading profile…" };
export const SECURITY_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading security settings…" };
export const GITHUB_TOKEN_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading your GitHub token…" };
export const SHOWCASE_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading the component showcase…" };
export const SHOWCASE_COMPONENT_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading the component…" };
export const SHOWCASE_DOCS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading the docs…" };
export const KANBAN_TASK_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading the item…" };

// ── In-component (section-level) announcements ──────────────────────────────

export const EMAIL_PREVIEW_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading preview…" };
export const EMAIL_TEMPLATE_DETAILS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading template details…" };
export const KYB_QUEUE_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading pending merchants…" };
export const KYB_MERCHANT_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading merchant details…" };
export const MERCHANT_DETAIL_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading merchant…" };
export const STORE_REQUEST_QUEUE_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading requests…" };
export const ROLES_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading roles…" };
export const PERMISSIONS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading permissions…" };
export const USER_MFA_HISTORY_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading recovery history…" };
export const SECTION_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Loading section…" };
/** The route guard while the session's permissions are still unknown. */
export const ROUTE_ACCESS_LOADING_LABELS: SkeletonRegionLabelsOverride = { loading: "Checking your access…" };
