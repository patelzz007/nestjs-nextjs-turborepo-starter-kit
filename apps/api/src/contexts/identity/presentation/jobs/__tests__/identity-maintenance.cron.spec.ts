import { describeRoutes, sent, type DispatchCase } from "../../../../../../e2e/support/controller-harness";
import { systemActor } from "../../../../../platform/application/actor-context";
import { CompleteDueMfaRecoveriesCommand } from "../../../application/commands/complete-due-mfa-recoveries/complete-due-mfa-recoveries.command";
import { PurgeStalePasswordResetTokensCommand } from "../../../application/commands/purge-stale-password-reset-tokens/purge-stale-password-reset-tokens.command";
import { PurgeStaleWebAuthnChallengesCommand } from "../../../application/commands/purge-stale-web-authn-challenges/purge-stale-web-authn-challenges.command";
import { MFA_RECOVERY_UNLOCK_OPERATION, PASSWORD_RESET_CLEANUP_OPERATION, WEB_AUTHN_CHALLENGE_CLEANUP_OPERATION } from "../../../application/ports/identity.tokens";
import { IdentityMaintenanceCron } from "../identity-maintenance.cron";

const MFA_RECOVERY_REASON = "Complete approved MFA recoveries whose security delay has elapsed";
const RESET_TOKEN_REASON = "Retire used and expired password reset tokens";
const WEB_AUTHN_CHALLENGE_REASON = "Retire expired WebAuthn ceremony challenges";
/** Rows one sweep handled: a busy tick logs, an idle one (0) stays quiet. */
const HANDLED = 4;

const mfa = sent(CompleteDueMfaRecoveriesCommand, {
	actor: systemActor(MFA_RECOVERY_UNLOCK_OPERATION, "cron", null, MFA_RECOVERY_REASON, null),
	input: { reason: MFA_RECOVERY_REASON },
});
const resetTokens = sent(PurgeStalePasswordResetTokensCommand, {
	actor: systemActor(PASSWORD_RESET_CLEANUP_OPERATION, "cron", null, RESET_TOKEN_REASON, null),
	input: { reason: RESET_TOKEN_REASON },
});
const challenges = sent(PurgeStaleWebAuthnChallengesCommand, {
	actor: systemActor(WEB_AUTHN_CHALLENGE_CLEANUP_OPERATION, "cron", null, WEB_AUTHN_CHALLENGE_REASON, null),
	input: { reason: WEB_AUTHN_CHALLENGE_REASON },
});

describeRoutes(IdentityMaintenanceCron, "provider", [
	...[HANDLED, 0].flatMap((handled: number): DispatchCase<IdentityMaintenanceCron>[] => [
		{
			handler: "completeDueMfaRecoveries",
			args: [],
			calls: "dispatch",
			with: [mfa, { kind: "cron", name: "IdentityMaintenanceCron.completeDueMfaRecoveries" }],
			answer: handled,
			replies: undefined,
		},
		{
			handler: "purgeStalePasswordResetTokens",
			args: [],
			calls: "dispatch",
			with: [resetTokens, { kind: "cron", name: "IdentityMaintenanceCron.purgeStalePasswordResetTokens" }],
			answer: handled,
			replies: undefined,
		},
		{
			handler: "purgeStaleWebAuthnChallenges",
			args: [],
			calls: "dispatch",
			with: [challenges, { kind: "cron", name: "IdentityMaintenanceCron.purgeStaleWebAuthnChallenges" }],
			answer: handled,
			replies: undefined,
		},
	]),
]);
