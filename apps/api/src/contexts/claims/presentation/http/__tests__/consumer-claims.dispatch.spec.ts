import { describeRoutes, sent } from "../../../../../../e2e/support/controller-harness";
import { ClaimRewardCommand } from "../../../application/commands/claim-reward/claim-reward.command";
import { IssueClaimQrCodesCommand } from "../../../application/commands/issue-claim-qr-codes/issue-claim-qr-codes.command";
import { RequestClaimOtpCommand } from "../../../application/commands/request-claim-otp/request-claim-otp.command";
import { ConsumerClaimsController } from "../consumer-claims.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const REWARD = { rewardId: "0199d0c0-0000-7000-8000-0000000000a1" };
const CLAIM = { claimId: "0199d0c0-0000-7000-8000-0000000000c1" };

describeRoutes(ConsumerClaimsController, "controller", [
	{ handler: "requestOtp", args: [ACTOR, REWARD], calls: "execute", with: [sent(RequestClaimOtpCommand, { actor: ACTOR, input: REWARD })] },
	{
		handler: "createClaim",
		args: [ACTOR, { ...REWARD, otp: "123456" }],
		calls: "execute",
		with: [sent(ClaimRewardCommand, { actor: ACTOR, input: { ...REWARD, otp: "123456" } })],
	},
	{ handler: "listClaims", args: [ACTOR, { page: 1 }], calls: "listMyClaims", with: [ACTOR, { page: 1 }] },
	{ handler: "getClaim", args: [ACTOR, CLAIM], calls: "getMyClaim", with: [ACTOR, CLAIM] },
	{ handler: "issueQrCodes", args: [ACTOR, CLAIM], calls: "execute", with: [sent(IssueClaimQrCodesCommand, { actor: ACTOR, input: CLAIM })] },
]);
