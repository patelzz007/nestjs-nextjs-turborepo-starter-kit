---
title: Data Classification Inventory
description: Classification of every Prisma model and non-DB data surface by tenant ownership.
order: 61
author: Backend Team
category: Security
date: 1772928000000
lastUpdated: 1772928000000
editedAt: 1795628880000
coverImage: /images/covers/technical/security/data-classification.webp
tags:
  - security
  - tenancy
  - data-classification
---

## Classification legend

| Class | Meaning | RLS / access |
| --- | --- | --- |
| **GLOBAL** | Platform-wide; not tenant-scoped | Bypass or public read catalog |
| **TENANT** | Owned by one tenant | `tenantId` + membership policies |
| **MEMBERSHIP** | Junction between user and tenant | Membership-scoped |
| **USER** | Owned by individual user (consumer) | `app_owns(user_id)` |
| **OPERATIONAL** | Infrastructure; no tenant business data | System operations only |

## Prisma models

| Model | Class | Tenant key | Notes |
| --- | --- | --- | --- |
| User | GLOBAL | — | Identity; own-row RLS for profile |
| Role, Permission, RolePermission | GLOBAL | — | Platform RBAC catalog |
| CapabilityDefinition, MerchantRoleCapability | GLOBAL | — | Capability catalog |
| UserRole, UserPermission | GLOBAL | — | Platform role assignments |
| PermissionAuditLog | OPERATIONAL | — | Platform RBAC audit |
| RefreshToken, PasswordResetToken, PasswordHistory | USER | user\_id | Auth artifacts |
| BackupCode, TwoFactorPendingSetup, TwoFactorLoginChallenge | USER | user\_id | MFA |
| MfaRecoveryRequest | USER | user\_id | MFA recovery |
| ImpersonationAuditLog | OPERATIONAL | — | Legacy; superseded by SupportAccessGrant audit |
| EmailLog | OPERATIONAL | — | Redacted operational logs |
| Region, Subregion, Country, State, City | GLOBAL | — | Geo reference |
| Product, SampleCategory, ProductImage | GLOBAL | — | Platform catalog |
| KanbanColumn (retired), KanbanPlanningColumn, KanbanExecutionColumn, KanbanLevelCounter, KanbanConversionStage, KanbanTask, KanbanTaskComment, KanbanTaskAttachment, KanbanChecklistItem, KanbanTaskWatcher, KanbanTaskLink, KanbanTaskActivity | GLOBAL | — | Platform staff's kanban boards (internal work notes; no customer data) |
| Tenant | TENANT | id | Canonical tenant root |
| TenantSlugHistory | TENANT | tenant\_id | Slug alias history |
| TenantLocation | TENANT | tenant\_id | Store/site |
| TenantMembership | MEMBERSHIP | tenant\_id | User ↔ org |
| TenantMembershipLocationScope | MEMBERSHIP | tenant\_id | Location grants |
| TenantMerchantProfile | TENANT | tenant\_id | KYB/branding |
| TenantInvitation, TenantAccessRequest | TENANT | tenant\_id | Join flows |
| TenantLifecycleEvent | OPERATIONAL | tenant\_id | State transitions audit |
| TenantPlacement | TENANT | tenant\_id | Future shard/dedicated routing |
| AuthorizationPolicyDraft/Version/Simulation | TENANT + GLOBAL | tenant\_id nullable | Platform guardrails have null org |
| SupportAccessGrant | OPERATIONAL | tenant\_id | JIT support |
| TenantEncryptionKey | TENANT | tenant\_id | Envelope key metadata |
| TenantAuditLog | TENANT | tenant\_id | Security + mutation audit |
| MerchantOrg | TENANT | tenant\_id | Legacy; links to Tenant |
| MerchantMember | MEMBERSHIP | tenant\_id via org | Migrating to TenantMembership |
| MerchantApiKey, MerchantTerminal, MerchantInvite | TENANT | tenant\_id |  |
| Reward, RewardRedemption, RewardAuditLog | TENANT | tenant\_id |  |
| MerchantKybDocument, MerchantKybFile, MerchantAsset | TENANT | tenant\_id |  |
| StoredFile | TENANT or USER | tenant\_id optional | User avatar vs org files |
| FileVariant | TENANT or USER | via parent file |  |
| RewardClaim, RewardClaimHold, RewardReferral, RewardOtpChallenge | USER | user\_id | Consumer-owned |
| RewardLegalAcceptance, RewardNotification | USER | user\_id |  |
| OutboxEvent, AnalyticsEvent | OPERATIONAL | optional org tag | Metadata tagging |
| AuditLog | CONFIDENTIAL (redacted request/response payloads, IP, User-Agent) | masked PII, secrets redacted | append-only, retention is a per-product compliance decision (ADR 025) |
| PlatformResourceIdempotencyRecord | OPERATIONAL | — |  |
| UserAvatar | USER | user\_id |  |
| UserPreference | USER | user\_id | A person's remembered UI choices (board grouping); no personal data beyond the owner |

## Non-database surfaces

| Surface | Class | Isolation control |
| --- | --- | --- |
| Redis auth cache | OPERATIONAL | Key: `auth:{userId}` — not tenant data |
| Redis authorization cache | OPERATIONAL | Key: user id; dropped on every role, grant or share change (`authz:invalidate`) |
| Merchant React Query cache | TENANT | Key must include `tenantId` |
| BullMQ job payloads | TENANT | Signed `TenantJobContext` |
| S3 object paths | TENANT | `orgs/{tenantId}/...` prefix |
| Kafka platform events | OPERATIONAL | Tenant id in envelope only. No email addresses: `email.log.updated` carries no recipient and is not keyed by it (the address stays in `EmailLog`) |
| Analytics warehouse rows | OPERATIONAL | `tenantId` tag + row policies |
| Webhook secrets | TENANT | Envelope-encrypted per tenant |

## Schema test requirement

Every new Prisma model must declare its classification in a schema comment and appear in this inventory before merge. CI test `data-classification.spec.ts` validates coverage.

## References

- `apps/api/prisma/schema.prisma`
- [Threat model](threat-model.md)
