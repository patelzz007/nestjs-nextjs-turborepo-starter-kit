import { describeRoutes, sent, type MessageClass } from "../../../../../../e2e/support/controller-harness";
import { testRequest } from "../../../../../../e2e/support/http-execution-context";
import { readSessionDeviceContext } from "../../../../../platform/presentation/http/security/session-device-context";
import { AcceptTeamInviteCommand } from "../../../application/commands/accept-team-invite/accept-team-invite.command";
import { BanCustomerCommand } from "../../../application/commands/ban-customer/ban-customer.command";
import { BanTenantCommand } from "../../../application/commands/ban-tenant/ban-tenant.command";
import { CloseLocationCommand } from "../../../application/commands/close-location/close-location.command";
import { CompleteMerchantOnboardingCommand } from "../../../application/commands/complete-merchant-onboarding/complete-merchant-onboarding.command";
import { CompleteOnboardingDocumentUploadCommand } from "../../../application/commands/complete-onboarding-document-upload/complete-onboarding-document-upload.command";
import { CompleteOnboardingDocumentUploadsCommand } from "../../../application/commands/complete-onboarding-document-uploads/complete-onboarding-document-uploads.command";
import { CreateLocationAsAdminCommand } from "../../../application/commands/create-location-as-admin/create-location-as-admin.command";
import { DecideKybCommand } from "../../../application/commands/decide-kyb/decide-kyb.command";
import { InviteMemberCommand } from "../../../application/commands/invite-member/invite-member.command";
import { LeaveTenantCommand } from "../../../application/commands/leave-tenant/leave-tenant.command";
import { LiftCustomerBanCommand } from "../../../application/commands/lift-customer-ban/lift-customer-ban.command";
import { ProposeLocationCommand } from "../../../application/commands/propose-location/propose-location.command";
import { ProvisionMerchantFromAdminInviteCommand } from "../../../application/commands/provision-merchant-from-admin-invite/provision-merchant-from-admin-invite.command";
import { ProvisionTenantFromPlatformInviteCommand } from "../../../application/commands/provision-tenant-from-platform-invite/provision-tenant-from-platform-invite.command";
import { ReactivateTenantCommand } from "../../../application/commands/reactivate-tenant/reactivate-tenant.command";
import { RegisterAndAcceptTeamInviteCommand } from "../../../application/commands/register-and-accept-team-invite/register-and-accept-team-invite.command";
import { ReinstateTenantCommand } from "../../../application/commands/reinstate-tenant/reinstate-tenant.command";
import { RejectSuspensionAppealCommand } from "../../../application/commands/reject-suspension-appeal/reject-suspension-appeal.command";
import { RemoveMemberFromLocationCommand } from "../../../application/commands/remove-member-from-location/remove-member-from-location.command";
import { RenameOwnMembershipCommand } from "../../../application/commands/rename-own-membership/rename-own-membership.command";
import { RequestOnboardingDocumentUploadCommand } from "../../../application/commands/request-onboarding-document-upload/request-onboarding-document-upload.command";
import { RequestOnboardingDocumentUploadsCommand } from "../../../application/commands/request-onboarding-document-uploads/request-onboarding-document-uploads.command";
import { RequestTenantAccessCommand } from "../../../application/commands/request-tenant-access/request-tenant-access.command";
import { ResubmitLocationCommand } from "../../../application/commands/resubmit-location/resubmit-location.command";
import { ReviewAccessRequestCommand } from "../../../application/commands/review-access-request/review-access-request.command";
import { ReviewLocationCommand } from "../../../application/commands/review-location/review-location.command";
import { RevokeInviteCommand } from "../../../application/commands/revoke-invite/revoke-invite.command";
import { SubmitKybCommand } from "../../../application/commands/submit-kyb/submit-kyb.command";
import { SubmitOnboardingDocumentsCommand } from "../../../application/commands/submit-onboarding-documents/submit-onboarding-documents.command";
import { SubmitSuspensionAppealCommand } from "../../../application/commands/submit-suspension-appeal/submit-suspension-appeal.command";
import { SuspendTenantCommand } from "../../../application/commands/suspend-tenant/suspend-tenant.command";
import { UnbanTenantCommand } from "../../../application/commands/unban-tenant/unban-tenant.command";
import { GetKybDocumentDownloadUrlQuery } from "../../../application/queries/get-kyb-document-download-url/get-kyb-document-download-url.query";
import { GetKybProfileQuery } from "../../../application/queries/get-kyb-profile/get-kyb-profile.query";
import { GetOnboardingDocumentStatusQuery } from "../../../application/queries/get-onboarding-document-status/get-onboarding-document-status.query";
import { ListCustomerBansQuery } from "../../../application/queries/list-customer-bans/list-customer-bans.query";
import { ListMembersQuery } from "../../../application/queries/list-members/list-members.query";
import { ListPendingInvitesQuery } from "../../../application/queries/list-pending-invites/list-pending-invites.query";
import { PreviewOnboardingInviteQuery } from "../../../application/queries/preview-onboarding-invite/preview-onboarding-invite.query";
import { PreviewTeamInviteQuery } from "../../../application/queries/preview-team-invite/preview-team-invite.query";
import { RewardsAdminInvitesController, RewardsAdminLocationRequestsController, RewardsAdminMerchantsController } from "../merchant-admin.controller";
import { MerchantOnboardingController } from "../merchant-onboarding.controller";
import { TenantAdminController } from "../tenant-admin.controller";
import { TenantCustomerBansController } from "../tenant-customer-bans.controller";
import { TenantKybController } from "../tenant-kyb.controller";
import { MembershipsBootstrapController } from "../tenant-memberships.controller";
import { TenantTeamInviteController } from "../tenant-team-invite.controller";
import { TenantController } from "../tenant.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const QUERY = { page: 1 };
const TENANT_ID = { tenantId: "org-1" };
const SLUG = { tenantSlug: "brew-and-bean" };
const LOCATION = { tenantSlug: "brew-and-bean", locationId: "location-1" };
const REASON = { reason: "Repeated chargebacks" };
const BODY = { name: "Brew & Bean Central" };
const OK = { ok: true };
const DOCUMENT_ID = "0199d0c0-0000-7000-8000-0000000000c1";

/** `execute` on the command or query bus with `type` built from the route's actor and `input`. */
function executes(type: MessageClass, input: object): readonly object[] {
	return [sent(type, { actor: ACTOR, input })];
}

describeRoutes(RewardsAdminInvitesController, "controller", [
	{ handler: "createInvite", args: [ACTOR, BODY], calls: "execute", with: executes(ProvisionMerchantFromAdminInviteCommand, BODY) },
	{ handler: "getInviteAvailability", args: [], calls: "availability", with: [], synchronous: true },
	{ handler: "previewInviteEmail", args: [{ businessName: "Brew" }], calls: "previewInviteEmail", with: [{ businessName: "Brew" }], synchronous: true },
]);

describeRoutes(RewardsAdminLocationRequestsController, "controller", [
	{ handler: "listLocationRequests", args: [ACTOR, QUERY], calls: "listLocationRequests", with: [ACTOR, QUERY] },
]);

describeRoutes(RewardsAdminMerchantsController, "controller", [
	{ handler: "listMerchants", args: [ACTOR, QUERY], calls: "listMerchants", with: [ACTOR, QUERY] },
	{ handler: "getMerchant", args: [ACTOR, TENANT_ID], calls: "getMerchantDetail", with: [ACTOR, TENANT_ID] },
	{
		handler: "downloadDocument",
		args: [ACTOR, { tenantId: "org-1", documentId: DOCUMENT_ID }, {}],
		calls: "execute",
		with: executes(GetKybDocumentDownloadUrlQuery, { requester: { kind: "admin", tenantId: "org-1" }, documentId: DOCUMENT_ID, disposition: "inline" }),
	},
	{
		handler: "downloadDocument",
		args: [ACTOR, { tenantId: "org-1", documentId: DOCUMENT_ID }, { disposition: "attachment" }],
		calls: "execute",
		with: executes(GetKybDocumentDownloadUrlQuery, { requester: { kind: "admin", tenantId: "org-1" }, documentId: DOCUMENT_ID, disposition: "attachment" }),
	},
	{
		handler: "updateKyb",
		args: [ACTOR, TENANT_ID, { status: "APPROVED" }],
		calls: "execute",
		with: executes(DecideKybCommand, { status: "APPROVED", tenantId: "org-1" }),
		replies: OK,
	},
	{ handler: "createLocation", args: [ACTOR, TENANT_ID, BODY], calls: "execute", with: executes(CreateLocationAsAdminCommand, { ...BODY, tenantId: "org-1" }) },
	{
		handler: "reviewLocation",
		args: [ACTOR, { tenantId: "org-1", locationId: "location-1" }, { decision: "APPROVE" }],
		calls: "execute",
		with: executes(ReviewLocationCommand, { decision: "APPROVE", tenantId: "org-1", locationId: "location-1" }),
	},
	{ handler: "getLifecycle", args: [TENANT_ID], calls: "getForPlatform", with: [TENANT_ID] },
	{ handler: "suspend", args: [ACTOR, TENANT_ID, REASON], calls: "execute", with: executes(SuspendTenantCommand, { tenantId: "org-1", reason: REASON.reason }) },
	{ handler: "reinstate", args: [ACTOR, TENANT_ID, REASON], calls: "execute", with: executes(ReinstateTenantCommand, { tenantId: "org-1", reason: REASON.reason }) },
	{ handler: "ban", args: [ACTOR, TENANT_ID, REASON], calls: "execute", with: executes(BanTenantCommand, { tenantId: "org-1", reason: REASON.reason }) },
	{ handler: "unban", args: [ACTOR, TENANT_ID, REASON], calls: "execute", with: executes(UnbanTenantCommand, { tenantId: "org-1", reason: REASON.reason }) },
	{
		handler: "rejectAppeal",
		args: [ACTOR, { tenantId: "org-1", appealId: "appeal-1" }, { note: "Evidence insufficient" }],
		calls: "execute",
		with: executes(RejectSuspensionAppealCommand, { tenantId: "org-1", appealId: "appeal-1", note: "Evidence insufficient" }),
	},
]);

describeRoutes(MerchantOnboardingController, "controller", [
	{ handler: "validateInvite", args: [ACTOR, BODY], calls: "execute", with: executes(PreviewOnboardingInviteQuery, BODY) },
	{ handler: "completeOnboarding", args: [ACTOR, BODY], calls: "execute", with: executes(CompleteMerchantOnboardingCommand, BODY) },
	{ handler: "createDocumentUploadUrl", args: [ACTOR, BODY], calls: "execute", with: executes(RequestOnboardingDocumentUploadCommand, BODY) },
	{ handler: "createDocumentUploadUrls", args: [ACTOR, BODY], calls: "execute", with: executes(RequestOnboardingDocumentUploadsCommand, BODY) },
	{ handler: "completeDocumentUpload", args: [ACTOR, BODY], calls: "execute", with: executes(CompleteOnboardingDocumentUploadCommand, BODY) },
	{ handler: "completeDocumentUploads", args: [ACTOR, BODY], calls: "execute", with: executes(CompleteOnboardingDocumentUploadsCommand, BODY) },
	{ handler: "submitDocuments", args: [ACTOR, BODY], calls: "execute", with: executes(SubmitOnboardingDocumentsCommand, BODY) },
	{ handler: "documentStatus", args: [ACTOR, BODY], calls: "execute", with: executes(GetOnboardingDocumentStatusQuery, BODY) },
]);

describeRoutes(TenantAdminController, "controller", [
	{ handler: "createInvite", args: [ACTOR, BODY], calls: "execute", with: executes(ProvisionTenantFromPlatformInviteCommand, BODY) },
]);

describeRoutes(TenantCustomerBansController, "controller", [
	{ handler: "list", args: [ACTOR, SLUG, QUERY], calls: "execute", with: executes(ListCustomerBansQuery, { ...SLUG, query: QUERY }) },
	{
		handler: "ban",
		args: [ACTOR, SLUG, { redemptionId: "redemption-1", reason: "Abuse" }],
		calls: "execute",
		with: executes(BanCustomerCommand, { ...SLUG, redemptionId: "redemption-1", reason: "Abuse" }),
	},
	{ handler: "lift", args: [ACTOR, { ...SLUG, banId: "ban-1" }], calls: "execute", with: executes(LiftCustomerBanCommand, { ...SLUG, banId: "ban-1" }), replies: OK },
]);

describeRoutes(TenantKybController, "controller", [
	{ handler: "getProfile", args: [ACTOR, SLUG], calls: "execute", with: executes(GetKybProfileQuery, SLUG) },
	{ handler: "submitKyb", args: [ACTOR, SLUG, BODY], calls: "execute", with: executes(SubmitKybCommand, { ...BODY, ...SLUG }) },
	{
		handler: "downloadDocument",
		args: [ACTOR, { ...SLUG, documentId: DOCUMENT_ID }, {}],
		calls: "execute",
		with: executes(GetKybDocumentDownloadUrlQuery, { requester: { kind: "member", tenantSlug: SLUG.tenantSlug }, documentId: DOCUMENT_ID, disposition: "inline" }),
	},
	{
		handler: "downloadDocument",
		args: [ACTOR, { ...SLUG, documentId: DOCUMENT_ID }, { disposition: "attachment" }],
		calls: "execute",
		with: executes(GetKybDocumentDownloadUrlQuery, { requester: { kind: "member", tenantSlug: SLUG.tenantSlug }, documentId: DOCUMENT_ID, disposition: "attachment" }),
	},
]);

describeRoutes(MembershipsBootstrapController, "controller", [{ handler: "listMemberships", args: [ACTOR, QUERY], calls: "listMyMemberships", with: [ACTOR, QUERY] }]);

const REQUEST = testRequest({ headers: { "user-agent": "Mozilla/5.0 (Macintosh) Firefox/130.0" }, ip: "203.0.113.9" });
const DEVICE = readSessionDeviceContext(REQUEST);
const REGISTRATION = { token: "invite-token", password: "correct horse battery staple" };

describeRoutes(TenantTeamInviteController, "controller", [
	{ handler: "validateTeamInvite", args: [ACTOR, { token: "invite-token" }], calls: "execute", with: executes(PreviewTeamInviteQuery, { token: "invite-token" }) },
	{
		handler: "acceptTeamInvite",
		args: [ACTOR, { email: "ada@example.com" }, { token: "invite-token" }],
		calls: "execute",
		with: executes(AcceptTeamInviteCommand, { token: "invite-token", email: "ada@example.com" }),
	},
	{
		handler: "registerAndAcceptTeamInvite",
		args: [ACTOR, REGISTRATION, "mobile", REQUEST],
		calls: "execute",
		with: executes(RegisterAndAcceptTeamInviteCommand, { body: REGISTRATION, clientType: "mobile", device: DEVICE }),
	},
	{
		handler: "registerAndAcceptTeamInvite",
		args: [ACTOR, REGISTRATION, undefined, REQUEST],
		calls: "execute",
		with: executes(RegisterAndAcceptTeamInviteCommand, { body: REGISTRATION, clientType: "merchant", device: DEVICE }),
	},
]);

describeRoutes(TenantController, "controller", [
	{ handler: "getContext", args: [ACTOR, SLUG], calls: "getContext", with: [ACTOR, SLUG] },
	{ handler: "getLifecycle", args: [ACTOR, SLUG], calls: "getForMember", with: [ACTOR, SLUG] },
	{
		handler: "submitAppeal",
		args: [ACTOR, SLUG, { message: "Please review" }],
		calls: "execute",
		with: executes(SubmitSuspensionAppealCommand, { ...SLUG, message: "Please review" }),
	},
	{ handler: "reactivate", args: [ACTOR, SLUG], calls: "execute", with: executes(ReactivateTenantCommand, SLUG) },
	{ handler: "leave", args: [ACTOR, SLUG], calls: "execute", with: executes(LeaveTenantCommand, SLUG) },
	{ handler: "requestAccess", args: [ACTOR, SLUG, BODY], calls: "execute", with: executes(RequestTenantAccessCommand, { ...BODY, ...SLUG }) },
	{ handler: "createLocation", args: [ACTOR, SLUG, BODY], calls: "execute", with: executes(ProposeLocationCommand, { ...BODY, ...SLUG }) },
	{ handler: "updateLocation", args: [ACTOR, LOCATION, BODY], calls: "execute", with: executes(ResubmitLocationCommand, { ...BODY, ...LOCATION }) },
	{ handler: "closeLocation", args: [ACTOR, LOCATION, REASON], calls: "execute", with: executes(CloseLocationCommand, { ...REASON, ...LOCATION }) },
	{
		handler: "removeMemberFromLocation",
		args: [ACTOR, { ...LOCATION, userId: "user-2" }, REASON],
		calls: "execute",
		with: executes(RemoveMemberFromLocationCommand, { ...REASON, ...LOCATION, userId: "user-2" }),
	},
	{ handler: "listMembers", args: [ACTOR, SLUG, QUERY], calls: "execute", with: executes(ListMembersQuery, { ...SLUG, query: QUERY }) },
	{ handler: "updateOwnMembership", args: [ACTOR, SLUG, BODY], calls: "execute", with: executes(RenameOwnMembershipCommand, { ...BODY, ...SLUG }) },
	{ handler: "listMemberInvites", args: [ACTOR, SLUG, QUERY], calls: "execute", with: executes(ListPendingInvitesQuery, { ...SLUG, query: QUERY }) },
	{ handler: "inviteMember", args: [ACTOR, SLUG, { email: "ada@example.com" }], calls: "execute", with: executes(InviteMemberCommand, { email: "ada@example.com", ...SLUG }) },
	{
		handler: "revokeMemberInvite",
		args: [ACTOR, { ...SLUG, inviteId: "invite-1" }],
		calls: "execute",
		with: executes(RevokeInviteCommand, { ...SLUG, inviteId: "invite-1" }),
		replies: { message: "Invitation revoked" },
	},
	{
		handler: "reviewAccessRequest",
		args: [ACTOR, { ...SLUG, requestId: "request-1" }, { decision: "APPROVE" }],
		calls: "execute",
		with: executes(ReviewAccessRequestCommand, { decision: "APPROVE", ...SLUG, requestId: "request-1" }),
		replies: { message: "Access request reviewed" },
	},
]);
