import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { accessToken, testRequest } from "../../../../../../e2e/support/http-execution-context";
import { callHandler, describeRoutes, mountWithRecorder, sent, type Mounted } from "../../../../../../e2e/support/controller-harness";
import { readSessionDeviceContext } from "../../../../../platform/presentation/http/security/session-device-context";
import { BanUserCommand } from "../../../application/commands/ban-user/ban-user.command";
import { ChangePasswordCommand } from "../../../application/commands/change-password/change-password.command";
import { CompleteBackupCodeLoginCommand } from "../../../application/commands/complete-backup-code-login/complete-backup-code-login.command";
import { CompletePasskeyRegistrationCommand } from "../../../application/commands/complete-passkey-registration/complete-passkey-registration.command";
import { CompletePasskeySecondFactorCommand } from "../../../application/commands/complete-passkey-second-factor/complete-passkey-second-factor.command";
import { CompletePasswordlessPasskeyLoginCommand } from "../../../application/commands/complete-passwordless-passkey-login/complete-passwordless-passkey-login.command";
import { CompleteTotpLoginCommand } from "../../../application/commands/complete-totp-login/complete-totp-login.command";
import { EnableTwoFactorCommand } from "../../../application/commands/enable-two-factor/enable-two-factor.command";
import { LogInCommand } from "../../../application/commands/log-in/log-in.command";
import { LogOutAllDevicesCommand } from "../../../application/commands/log-out-all-devices/log-out-all-devices.command";
import { LogOutDeviceCommand } from "../../../application/commands/log-out-device/log-out-device.command";
import { RedeemMagicLinkCommand } from "../../../application/commands/redeem-magic-link/redeem-magic-link.command";
import { RefreshSessionCommand } from "../../../application/commands/refresh-session/refresh-session.command";
import { RequestMagicLinkCommand } from "../../../application/commands/request-magic-link/request-magic-link.command";
import { RemovePasskeyCommand } from "../../../application/commands/remove-passkey/remove-passkey.command";
import { RenamePasskeyCommand } from "../../../application/commands/rename-passkey/rename-passkey.command";
import { RequestMfaRecoveryCommand } from "../../../application/commands/request-mfa-recovery/request-mfa-recovery.command";
import { RequestPasswordResetCommand } from "../../../application/commands/request-password-reset/request-password-reset.command";
import { ResendVerificationEmailCommand } from "../../../application/commands/resend-verification-email/resend-verification-email.command";
import { ResetOwnPreferenceCommand } from "../../../application/commands/reset-own-preference/reset-own-preference.command";
import { ResetPasswordCommand } from "../../../application/commands/reset-password/reset-password.command";
import { ReviewMfaRecoveryCommand } from "../../../application/commands/review-mfa-recovery/review-mfa-recovery.command";
import { RevokeMySessionCommand } from "../../../application/commands/revoke-my-session/revoke-my-session.command";
import { RotateTwoFactorCommand } from "../../../application/commands/rotate-two-factor/rotate-two-factor.command";
import { SetOwnLanguageCommand } from "../../../application/commands/set-own-language/set-own-language.command";
import { SetOwnPreferenceCommand } from "../../../application/commands/set-own-preference/set-own-preference.command";
import { SignUpCommand } from "../../../application/commands/sign-up/sign-up.command";
import { StartImpersonationCommand } from "../../../application/commands/start-impersonation/start-impersonation.command";
import { StartPasskeyRegistrationCommand } from "../../../application/commands/start-passkey-registration/start-passkey-registration.command";
import { StartPasskeySecondFactorCommand } from "../../../application/commands/start-passkey-second-factor/start-passkey-second-factor.command";
import { StartPasswordlessPasskeyLoginCommand } from "../../../application/commands/start-passwordless-passkey-login/start-passwordless-passkey-login.command";
import { StartTwoFactorSetupCommand } from "../../../application/commands/start-two-factor-setup/start-two-factor-setup.command";
import { StopImpersonationCommand } from "../../../application/commands/stop-impersonation/stop-impersonation.command";
import { UnbanUserCommand } from "../../../application/commands/unban-user/unban-user.command";
import { UnlockAccountCommand } from "../../../application/commands/unlock-account/unlock-account.command";
import { UpdateOwnProfileCommand } from "../../../application/commands/update-own-profile/update-own-profile.command";
import { VerifyEmailCommand } from "../../../application/commands/verify-email/verify-email.command";
import { VerifyNewDeviceLoginCommand } from "../../../application/commands/verify-new-device-login/verify-new-device-login.command";
import { CheckBackupCodeQuery } from "../../../application/queries/check-backup-code/check-backup-code.query";
import { CheckPasswordResetTokenQuery } from "../../../application/queries/check-password-reset-token/check-password-reset-token.query";
import { GetMeQuery } from "../../../application/queries/get-me/get-me.query";
import { GetSessionPermissionsQuery } from "../../../application/queries/get-session-permissions/get-session-permissions.query";
import { GetUserForAdminQuery } from "../../../application/queries/get-user-for-admin/get-user-for-admin.query";
import { ListUsersForAdminQuery } from "../../../application/queries/list-users-for-admin/list-users-for-admin.query";
import { AuthController } from "../auth.controller";
import { clientTypeFromHeaderOrQuery } from "../auth-flow-client-type";
import { ImpersonationController } from "../impersonation.controller";
import { MagicLinkController } from "../magic-link.controller";
import { MfaRecoveryController } from "../mfa-recovery.controller";
import { PasskeysController } from "../passkeys.controller";
import { PreferencesController } from "../preferences.controller";
import { ProfileController } from "../profile.controller";
import { SessionStatusController } from "../session-status.controller";
import { SessionsController } from "../sessions.controller";
import { TwoFactorController } from "../two-factor.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const USER_ID = "user-1";
const OTHER_USER_ID = "0199d0c0-0000-7000-8000-000000000002";
const ADMIN_ID = "admin-1";
const QUERY = { page: 1 };
const USER = accessToken({ sub: USER_ID, id: USER_ID, sid: "session-1" });
const IMPERSONATED = accessToken({ sub: USER_ID, id: USER_ID, isImpersonating: true });
const REFRESH = { sub: USER_ID, email: "user@example.com", jti: "refresh-session-1", tokenType: "refresh" };
/** A browser sign-in request: its device is described from these headers and the IP. */
const REQUEST = testRequest({ headers: { "user-agent": "Mozilla/5.0 (Macintosh) Firefox/130.0", "x-client-type": "web" }, ip: "203.0.113.9" });
const DEVICE = readSessionDeviceContext(REQUEST);
const SIGNUP = { email: "new@example.com", password: "correct horse battery staple", fullName: "New Person" };
const LOGIN = { email: "user@example.com", password: "correct horse battery staple" };
/** When the administrator last passed MFA (epoch ms), carried into the impersonation. */
const MFA_ASSURED_AT = 1_790_000_000_000;
/** A JWT `exp` (epoch seconds), and the epoch-ms conversion the session status applies. */
const EXPIRES_AT_SECONDS = 1_800_000_000;
const MS_PER_SECOND = 1000;
const succeeded = (flow: string): { readonly method: string; readonly matching: object } => ({ method: "recordFlow", matching: { flow, status: "succeeded" } });

describeRoutes(AuthController, "controller", [
	{
		handler: "signup",
		args: [SIGNUP, "web", {}, ACTOR],
		calls: "execute",
		with: [sent(SignUpCommand, { actor: ACTOR, input: { body: SIGNUP, clientType: "web" } })],
		alsoRecords: [succeeded("signup")],
	},
	{
		handler: "signup",
		args: [SIGNUP, undefined, { client_type: "mobile" }, ACTOR],
		calls: "execute",
		with: [sent(SignUpCommand, { actor: ACTOR, input: { body: SIGNUP, clientType: "mobile" } })],
		alsoRecords: [succeeded("signup")],
	},
	{
		handler: "login",
		args: [LOGIN, undefined, { client_type: "mobile" }, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(LogInCommand, { actor: ACTOR, input: { body: LOGIN, clientType: "mobile", device: DEVICE } })],
		alsoRecords: [{ method: "recordFlow", matching: { flow: "login", clientType: "mobile", status: "succeeded" } }],
	},
	{
		handler: "login",
		args: [LOGIN, "web", {}, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(LogInCommand, { actor: ACTOR, input: { body: LOGIN, clientType: "web", device: DEVICE } })],
		alsoRecords: [{ method: "recordFlow", matching: { flow: "login", clientType: "web" } }],
	},
	{
		handler: "resendVerification",
		args: [{ email: "user@example.com" }, "web", {}, ACTOR],
		calls: "execute",
		with: [sent(ResendVerificationEmailCommand, { actor: ACTOR, input: { email: "user@example.com", clientType: "web" } })],
	},
	{
		handler: "resendVerification",
		args: [{ email: "user@example.com" }, undefined, { client_type: "merchant" }, ACTOR],
		calls: "execute",
		with: [sent(ResendVerificationEmailCommand, { actor: ACTOR, input: { email: "user@example.com", clientType: "merchant" } })],
	},
	{
		handler: "forgotPassword",
		args: [{ email: "user@example.com" }, undefined, {}, ACTOR],
		calls: "execute",
		with: [sent(RequestPasswordResetCommand, { actor: ACTOR, input: { email: "user@example.com", clientType: undefined } })],
		alsoRecords: [{ method: "recordFlow", matching: { flow: "forgot-password", clientType: null } }],
	},
	{
		handler: "resetPassword",
		args: [{ token: "reset-token", password: "a new long password" }, ACTOR],
		calls: "execute",
		with: [sent(ResetPasswordCommand, { actor: ACTOR, input: { token: "reset-token", password: "a new long password" } })],
		alsoRecords: [succeeded("reset-password")],
	},
	{
		handler: "validateResetToken",
		args: [{ token: "reset-token" }, ACTOR],
		calls: "execute",
		with: [sent(CheckPasswordResetTokenQuery, { actor: ACTOR, input: { token: "reset-token" } })],
	},
	{
		handler: "verifyLogin",
		args: [{ verificationId: "verification-1", code: "123456" }, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(VerifyNewDeviceLoginCommand, { actor: ACTOR, input: { verificationId: "verification-1", code: "123456", device: DEVICE } })],
	},
	{
		handler: "changePassword",
		args: [USER_ID, { currentPassword: "old password", newPassword: "a new long password" }, ACTOR],
		calls: "execute",
		with: [sent(ChangePasswordCommand, { actor: ACTOR, input: { userId: USER_ID, currentPassword: "old password", newPassword: "a new long password" } })],
		alsoRecords: [succeeded("change-password")],
	},
	{ handler: "getMe", args: [USER_ID, ACTOR], calls: "execute", with: [sent(GetMeQuery, { actor: ACTOR, input: { userId: USER_ID } })] },
	{
		handler: "getSessionPermissions",
		args: [USER_ID, USER, ACTOR],
		calls: "execute",
		with: [sent(GetSessionPermissionsQuery, { actor: ACTOR, input: { userId: USER_ID, accessPayload: USER } })],
	},
	{
		handler: "verifyEmail",
		args: [{ token: "verify-token" }, ACTOR],
		calls: "execute",
		with: [sent(VerifyEmailCommand, { actor: ACTOR, input: { token: "verify-token" } })],
		alsoRecords: [succeeded("verify-email")],
	},
	{ handler: "getAdminUsersList", args: [QUERY, ACTOR], calls: "execute", with: [sent(ListUsersForAdminQuery, { actor: ACTOR, input: { query: QUERY } })] },
	{ handler: "getAdminUserDetail", args: [OTHER_USER_ID, ACTOR], calls: "execute", with: [sent(GetUserForAdminQuery, { actor: ACTOR, input: { userId: OTHER_USER_ID } })] },
	{ handler: "unlockUser", args: [OTHER_USER_ID, ACTOR], calls: "execute", with: [sent(UnlockAccountCommand, { actor: ACTOR, input: { userId: OTHER_USER_ID } })] },
	{
		handler: "banUser",
		args: [OTHER_USER_ID, { reason: "Repeated fraud attempts" }, ADMIN_ID, ACTOR],
		calls: "execute",
		with: [sent(BanUserCommand, { actor: ACTOR, input: { userId: OTHER_USER_ID, adminUserId: ADMIN_ID, reason: "Repeated fraud attempts" } })],
	},
	{ handler: "unbanUser", args: [OTHER_USER_ID, ACTOR], calls: "execute", with: [sent(UnbanUserCommand, { actor: ACTOR, input: { userId: OTHER_USER_ID } })] },
]);

describeRoutes(ProfileController, "controller", [
	{ handler: "getOwnProfile", args: [USER, ACTOR], calls: "ownProfile", with: [ACTOR, USER_ID] },
	{
		handler: "updateOwnProfile",
		args: [USER, { fullName: "Ada", version: 1 }, ACTOR],
		calls: "execute",
		with: [sent(UpdateOwnProfileCommand, { actor: ACTOR, input: { userId: USER_ID, isImpersonating: false, body: { fullName: "Ada", version: 1 } } })],
	},
	{
		handler: "updateOwnProfile",
		args: [IMPERSONATED, { fullName: "Ada", version: 1 }, ACTOR],
		calls: "execute",
		with: [sent(UpdateOwnProfileCommand, { actor: ACTOR, input: { userId: USER_ID, isImpersonating: true, body: { fullName: "Ada", version: 1 } } })],
	},
	{
		handler: "setOwnLanguage",
		args: [USER, { language: "en" }, ACTOR],
		calls: "execute",
		with: [sent(SetOwnLanguageCommand, { actor: ACTOR, input: { userId: USER_ID, isImpersonating: false, language: "en" } })],
	},
]);

describeRoutes(PreferencesController, "controller", [
	{ handler: "list", args: [USER, ACTOR], calls: "ownPreferences", with: [ACTOR, USER_ID] },
	{
		handler: "set",
		args: [USER, { key: "theme" }, { value: "dark" }, ACTOR],
		calls: "execute",
		with: [sent(SetOwnPreferenceCommand, { actor: ACTOR, userId: USER_ID, input: { key: "theme", value: "dark" } })],
	},
	{ handler: "reset", args: [USER, { key: "theme" }, ACTOR], calls: "execute", with: [sent(ResetOwnPreferenceCommand, { actor: ACTOR, userId: USER_ID, key: "theme" })] },
]);

describeRoutes(MfaRecoveryController, "controller", [
	{
		handler: "initiateRecovery",
		args: [USER_ID, { reason: "Lost my phone and backup codes" }, ACTOR],
		calls: "execute",
		with: [sent(RequestMfaRecoveryCommand, { actor: ACTOR, input: { userId: USER_ID, reason: "Lost my phone and backup codes" } })],
	},
	{ handler: "getRecoveryStatus", args: [USER_ID, ACTOR], calls: "mfaRecoveryStatus", with: [ACTOR, USER_ID] },
	{ handler: "listRecoveryRequests", args: [QUERY, ACTOR], calls: "mfaRecoveryRequests", with: [ACTOR, QUERY] },
	{
		handler: "reviewRecovery",
		args: [ADMIN_ID, { requestId: "request-1", action: "approve", notes: "Identity confirmed" }, ACTOR],
		calls: "execute",
		with: [sent(ReviewMfaRecoveryCommand, { actor: ACTOR, input: { reviewerId: ADMIN_ID, requestId: "request-1", decision: "approve", notes: "Identity confirmed" } })],
	},
]);

describeRoutes(TwoFactorController, "controller", [
	{ handler: "startSetup", args: [USER_ID, {}, ACTOR], calls: "execute", with: [sent(StartTwoFactorSetupCommand, { actor: ACTOR, input: { userId: USER_ID } })] },
	{
		handler: "enableTwoFactor",
		args: [USER_ID, { token: "123456" }, ACTOR],
		calls: "execute",
		with: [sent(EnableTwoFactorCommand, { actor: ACTOR, input: { userId: USER_ID, token: "123456" } })],
	},
	{
		handler: "rotateTwoFactor",
		args: [USER_ID, { password: "pw", token: "123456", backupCode: undefined }, ACTOR],
		calls: "execute",
		with: [sent(RotateTwoFactorCommand, { actor: ACTOR, input: { userId: USER_ID, password: "pw", token: "123456", backupCode: undefined } })],
	},
	{ handler: "getBackupCodesRemaining", args: [USER_ID, ACTOR], calls: "remainingBackupCodes", with: [ACTOR, USER_ID] },
	{
		handler: "verifyBackupCode",
		args: [USER_ID, { backupCode: "ABCD-EFGH" }, ACTOR],
		calls: "execute",
		with: [sent(CheckBackupCodeQuery, { actor: ACTOR, input: { userId: USER_ID, backupCode: "ABCD-EFGH" } })],
	},
	{
		handler: "loginWithTwoFactor",
		args: [{ tempToken: "temp", token: "123456" }, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(CompleteTotpLoginCommand, { actor: ACTOR, input: { tempToken: "temp", token: "123456", device: DEVICE } })],
	},
	{
		handler: "loginWithBackupCode",
		args: [{ tempToken: "temp", backupCode: "ABCD-EFGH" }, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(CompleteBackupCodeLoginCommand, { actor: ACTOR, input: { tempToken: "temp", backupCode: "ABCD-EFGH", device: DEVICE } })],
	},
]);

/** A mobile refresh: the refresh token travels in the body (ADR 029). */
const MOBILE_REFRESH = testRequest({ headers: { "x-client-type": "mobile", "user-agent": "Expo/1 CFNetwork Darwin" }, body: { refreshToken: "refresh-token" } });

describeRoutes(SessionsController, "controller", [
	{
		handler: "refreshToken",
		args: [REFRESH, {}, MOBILE_REFRESH, ACTOR],
		calls: "execute",
		with: [
			sent(RefreshSessionCommand, {
				actor: ACTOR,
				input: { userId: USER_ID, sessionId: REFRESH.jti, rawRefreshToken: "refresh-token", device: readSessionDeviceContext(MOBILE_REFRESH) },
			}),
		],
		answer: { accessToken: "access", refreshToken: "refresh" },
		replies: { accessToken: "access", refreshToken: "refresh", message: "Tokens refreshed successfully" },
	},
	{
		handler: "logout",
		args: [REFRESH, {}, ACTOR],
		calls: "execute",
		with: [sent(LogOutDeviceCommand, { actor: ACTOR, input: { userId: USER_ID, sessionId: REFRESH.jti } })],
		replies: { message: "Logged out successfully" },
	},
	{
		handler: "logoutAll",
		args: [REFRESH, {}, ACTOR],
		calls: "execute",
		with: [sent(LogOutAllDevicesCommand, { actor: ACTOR, input: { userId: USER_ID } })],
		replies: { message: "Logged out from all devices" },
	},
	{ handler: "getSessions", args: [USER, ACTOR, QUERY], calls: "activeSessions", with: [ACTOR, { userId: USER_ID, currentSessionId: "session-1", query: QUERY }] },
	{
		handler: "getSessions",
		args: [accessToken({ sid: undefined }), ACTOR, QUERY],
		calls: "activeSessions",
		with: [ACTOR, { userId: USER_ID, currentSessionId: null, query: QUERY }],
	},
	{ handler: "revokeSession", args: ["session-2", ACTOR], calls: "execute", with: [sent(RevokeMySessionCommand, { actor: ACTOR, input: { sessionId: "session-2" } })] },
]);

describe("SessionsController without a session", () => {
	let mounted: Mounted<SessionsController>;

	beforeAll(async () => {
		mounted = await mountWithRecorder(SessionsController, "controller");
	});

	afterAll(async () => {
		await mounted.close();
	});

	it("answers 401 REFRESH_TOKEN_MISSING when the request presents no refresh token", async () => {
		mounted.recorder.reset();
		const request = testRequest({ headers: { "x-client-type": "mobile" } });

		await expect(callHandler(mounted.instance, "refreshToken", [REFRESH, {}, request, ACTOR])).rejects.toBeInstanceOf(UnauthorizedException);
		expect(mounted.recorder.calls).toEqual([]);
	});

	it("logs out idempotently: with no session to end it ends nothing and still succeeds", async () => {
		mounted.recorder.reset();

		await expect(callHandler(mounted.instance, "logout", [undefined, {}, ACTOR])).resolves.toEqual({ message: "Logged out successfully" });
		expect(mounted.recorder.calls).toEqual([]);
	});
});

describeRoutes(PasskeysController, "controller", [
	{ handler: "appAssociations", args: [], calls: "appAssociations", with: [], synchronous: true },
	{ handler: "listPasskeys", args: [USER_ID, ACTOR], calls: "passkeys", with: [ACTOR, USER_ID] },
	{
		handler: "startRegistration",
		args: [USER_ID, { password: "pw" }, ACTOR],
		calls: "execute",
		with: [sent(StartPasskeyRegistrationCommand, { actor: ACTOR, input: { userId: USER_ID, password: "pw" } })],
	},
	{
		handler: "completeRegistration",
		args: [USER_ID, { challengeId: "challenge-1", name: "Laptop", response: { id: "credential" } }, ACTOR],
		calls: "execute",
		with: [sent(CompletePasskeyRegistrationCommand, { actor: ACTOR, input: { userId: USER_ID, challengeId: "challenge-1", name: "Laptop", response: { id: "credential" } } })],
	},
	{
		handler: "renamePasskey",
		args: [USER_ID, { passkeyId: "passkey-1" }, { name: "Phone" }, ACTOR],
		calls: "execute",
		with: [sent(RenamePasskeyCommand, { actor: ACTOR, input: { userId: USER_ID, passkeyId: "passkey-1", name: "Phone" } })],
	},
	{
		handler: "removePasskey",
		args: [USER_ID, { passkeyId: "passkey-1" }, ACTOR],
		calls: "execute",
		with: [sent(RemovePasskeyCommand, { actor: ACTOR, input: { userId: USER_ID, passkeyId: "passkey-1" } })],
	},
	{
		handler: "startSecondFactor",
		args: [{ tempToken: "temp" }, ACTOR],
		calls: "execute",
		with: [sent(StartPasskeySecondFactorCommand, { actor: ACTOR, input: { tempToken: "temp" } })],
	},
	{
		handler: "completeSecondFactor",
		args: [{ tempToken: "temp", challengeId: "challenge-1", response: { id: "credential" } }, REQUEST, ACTOR],
		calls: "execute",
		with: [
			sent(CompletePasskeySecondFactorCommand, { actor: ACTOR, input: { tempToken: "temp", challengeId: "challenge-1", response: { id: "credential" }, device: DEVICE } }),
		],
	},
	{
		handler: "startPasswordless",
		args: [{}, "web", {}, ACTOR],
		calls: "execute",
		with: [sent(StartPasswordlessPasskeyLoginCommand, { actor: ACTOR, input: { clientType: "web" } })],
	},
	{
		handler: "startPasswordless",
		args: [{}, undefined, { client_type: "mobile" }, ACTOR],
		calls: "execute",
		with: [sent(StartPasswordlessPasskeyLoginCommand, { actor: ACTOR, input: { clientType: "mobile" } })],
	},
	{
		handler: "completePasswordless",
		args: [{ challengeId: "challenge-1", response: { id: "credential" } }, undefined, { client_type: "mobile" }, REQUEST, ACTOR],
		calls: "execute",
		with: [
			sent(CompletePasswordlessPasskeyLoginCommand, {
				actor: ACTOR,
				input: { challengeId: "challenge-1", response: { id: "credential" }, clientType: "mobile", device: DEVICE },
			}),
		],
	},
	{
		handler: "completePasswordless",
		args: [{ challengeId: "challenge-1", response: { id: "credential" } }, "web", {}, REQUEST, ACTOR],
		calls: "execute",
		with: [
			sent(CompletePasswordlessPasskeyLoginCommand, {
				actor: ACTOR,
				input: { challengeId: "challenge-1", response: { id: "credential" }, clientType: "web", device: DEVICE },
			}),
		],
	},
]);

const MAGIC_TOKEN = "ab".repeat(32);

describeRoutes(MagicLinkController, "controller", [
	{
		handler: "request",
		args: [{ email: "user@example.com" }, undefined, { client_type: "merchant" }, ACTOR],
		calls: "execute",
		with: [sent(RequestMagicLinkCommand, { actor: ACTOR, input: { email: "user@example.com", clientType: "merchant" } })],
		// Asking for the email is tracked as its own flow (the handler names the subject; without it, a 500).
		alsoRecords: [{ method: "recordFlow", matching: { flow: "magic-link-request", clientType: "merchant", status: "succeeded" } }],
	},
	{
		handler: "request",
		args: [{ email: "user@example.com" }, "admin", { client_type: "merchant" }, ACTOR],
		calls: "execute",
		with: [sent(RequestMagicLinkCommand, { actor: ACTOR, input: { email: "user@example.com", clientType: "admin" } })],
		alsoRecords: [{ method: "recordFlow", matching: { flow: "magic-link-request", clientType: "admin" } }],
	},
	{
		handler: "redeem",
		args: [{ token: MAGIC_TOKEN }, "web", {}, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(RedeemMagicLinkCommand, { actor: ACTOR, input: { proof: { via: "token", token: MAGIC_TOKEN }, clientType: "web", device: DEVICE } })],
		// A redemption is a sign-in: tracked as the `login` flow (without it, identifySubject() threw a 500).
		alsoRecords: [{ method: "recordFlow", matching: { flow: "login", clientType: "web", status: "succeeded" } }],
	},
	{
		handler: "redeem",
		args: [{ token: MAGIC_TOKEN }, undefined, { client_type: "mobile" }, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(RedeemMagicLinkCommand, { actor: ACTOR, input: { proof: { via: "token", token: MAGIC_TOKEN }, clientType: "mobile", device: DEVICE } })],
		alsoRecords: [{ method: "recordFlow", matching: { flow: "login", clientType: "mobile" } }],
	},
	{
		handler: "redeemCode",
		args: [{ email: "user@example.com", code: "048213" }, undefined, { client_type: "mobile" }, REQUEST, ACTOR],
		calls: "execute",
		with: [
			sent(RedeemMagicLinkCommand, {
				actor: ACTOR,
				input: { proof: { via: "code", email: "user@example.com", code: "048213" }, clientType: "mobile", device: DEVICE },
			}),
		],
		alsoRecords: [{ method: "recordFlow", matching: { flow: "login", clientType: "mobile", status: "succeeded" } }],
	},
	{
		handler: "redeemCode",
		args: [{ email: "user@example.com", code: "048213" }, "web", {}, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(RedeemMagicLinkCommand, { actor: ACTOR, input: { proof: { via: "code", email: "user@example.com", code: "048213" }, clientType: "web", device: DEVICE } })],
		alsoRecords: [{ method: "recordFlow", matching: { flow: "login", clientType: "web" } }],
	},
]);

/** The administrator's own token while impersonating (the session the stop route restores). */
const IMPERSONATING_ADMIN = accessToken({
	sub: OTHER_USER_ID,
	id: OTHER_USER_ID,
	isImpersonating: true,
	originalUserId: ADMIN_ID,
	impersonationSessionId: "impersonation-1",
});
const CLIENT = { ipAddress: REQUEST.ip, userAgent: "Mozilla/5.0 (Macintosh) Firefox/130.0" };

describeRoutes(ImpersonationController, "controller", [
	{
		handler: "impersonate",
		args: [accessToken({ mfaAssuredAt: MFA_ASSURED_AT }), OTHER_USER_ID, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(StartImpersonationCommand, { actor: ACTOR, input: { targetUserId: OTHER_USER_ID, mfaAssuredAt: MFA_ASSURED_AT, ...CLIENT } })],
	},
	{
		handler: "impersonate",
		args: [accessToken(), OTHER_USER_ID, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(StartImpersonationCommand, { actor: ACTOR, input: { targetUserId: OTHER_USER_ID, mfaAssuredAt: null, ...CLIENT } })],
	},
	{
		handler: "stopImpersonation",
		args: [IMPERSONATING_ADMIN, MOBILE_REFRESH, ACTOR],
		calls: "execute",
		with: [
			sent(StopImpersonationCommand, {
				actor: ACTOR,
				input: {
					impersonatorId: ADMIN_ID,
					targetUserId: OTHER_USER_ID,
					impersonationSessionId: "impersonation-1",
					presentedRefreshToken: "refresh-token",
					ipAddress: MOBILE_REFRESH.ip,
					userAgent: "Expo/1 CFNetwork Darwin",
				},
			}),
		],
	},
]);

describe("ImpersonationController refusals", () => {
	let mounted: Mounted<ImpersonationController>;

	beforeAll(async () => {
		mounted = await mountWithRecorder(ImpersonationController, "controller");
	});

	afterAll(async () => {
		await mounted.close();
	});

	it("answers 400 ACCESS_TOKEN_REQUIRED for a caller authenticated by anything but an access token", async () => {
		await expect(callHandler(mounted.instance, "impersonate", [REFRESH, OTHER_USER_ID, REQUEST, ACTOR])).rejects.toMatchObject({
			response: { error: "ACCESS_TOKEN_REQUIRED" },
		});
	});

	it.each([
		["not impersonating", accessToken()],
		["missing the administrator", accessToken({ isImpersonating: true, impersonationSessionId: "impersonation-1" })],
		["missing the impersonation session", accessToken({ isImpersonating: true, originalUserId: ADMIN_ID })],
	])("answers 400 NOT_IMPERSONATING for a session %s", async (_case, user) => {
		await expect(callHandler(mounted.instance, "stopImpersonation", [user, MOBILE_REFRESH, ACTOR])).rejects.toBeInstanceOf(BadRequestException);
	});

	it("answers 401 REFRESH_TOKEN_MISSING without the administrator's refresh token", async () => {
		const request = testRequest({ headers: { "x-client-type": "mobile" } });

		await expect(callHandler(mounted.instance, "stopImpersonation", [IMPERSONATING_ADMIN, request, ACTOR])).rejects.toMatchObject({
			response: { error: "REFRESH_TOKEN_MISSING" },
		});
	});
});

describe("SessionStatusController", () => {
	it("reports who is signed in and when the access token expires (epoch ms), or null for a token without expiry", () => {
		const controller = new SessionStatusController();

		expect(controller.getSession(accessToken({ exp: EXPIRES_AT_SECONDS }))).toMatchObject({
			userId: "user-1",
			email: "user@example.com",
			expiresAt: EXPIRES_AT_SECONDS * MS_PER_SECOND,
		});
		expect(controller.getSession(accessToken({ exp: undefined }))).toMatchObject({ expiresAt: null });
	});
});

describe("clientTypeFromHeaderOrQuery", () => {
	it("prefers the X-Client-Type header, falls back to ?client_type=, and records none otherwise", () => {
		expect(clientTypeFromHeaderOrQuery({}, "admin", { client_type: "mobile" })).toBe("admin");
		expect(clientTypeFromHeaderOrQuery({}, undefined, { client_type: "mobile" })).toBe("mobile");
		expect(clientTypeFromHeaderOrQuery({}, undefined, {})).toBeNull();
		expect(clientTypeFromHeaderOrQuery({}, undefined, { client_type: "television" })).toBeNull();
	});
});
