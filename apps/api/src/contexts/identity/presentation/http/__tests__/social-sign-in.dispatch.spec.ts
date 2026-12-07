import { describe, expect, it } from "vitest";

import { testRequest } from "../../../../../../e2e/support/http-execution-context";
import { describeRoutes, sent } from "../../../../../../e2e/support/controller-harness";
import { readSessionDeviceContext } from "../../../../../platform/presentation/http/security/session-device-context";
import { CompleteSocialLinkCommand } from "../../../application/commands/complete-social-link/complete-social-link.command";
import { CompleteSocialSignInCommand } from "../../../application/commands/complete-social-sign-in/complete-social-sign-in.command";
import { StartSocialSignInCommand } from "../../../application/commands/start-social-sign-in/start-social-sign-in.command";
import { UnlinkSocialIdentityCommand } from "../../../application/commands/unlink-social-identity/unlink-social-identity.command";
import { SocialSignInController } from "../social-sign-in.controller";

const ACTOR = { kind: "user", userId: "user-1" };
const USER_ID = "user-1";
const SECRET = "ab".repeat(32);
const PROOF = { state: SECRET, code: "code-1", binding: SECRET };
const REQUEST = testRequest({ headers: { "user-agent": "Mozilla/5.0 (Macintosh) Firefox/130.0", "x-client-type": "web" }, ip: "203.0.113.9" });
const DEVICE = readSessionDeviceContext(REQUEST);
const ANSWER = { state: SECRET, code: "code-1" };

/** A Fastify reply that records the redirect it was told to send. */
class RecordingReply {
	public readonly redirects: (readonly [string, number])[] = [];

	public redirect(url: string, status: number): Promise<void> {
		this.redirects.push([url, status]);
		return Promise.resolve();
	}
}

const REPLY = new RecordingReply();

describeRoutes(SocialSignInController, "controller", [
	{ handler: "providers", args: [], calls: "providers", with: [], synchronous: true },
	{
		handler: "start",
		args: [{ provider: "GOOGLE" }, undefined, { client_type: "merchant" }, ACTOR],
		calls: "execute",
		with: [sent(StartSocialSignInCommand, { actor: ACTOR, input: { provider: "GOOGLE", intent: { purpose: "SIGN_IN" }, clientType: "merchant", returnUrl: undefined } })],
	},
	{
		handler: "start",
		args: [{ provider: "APPLE", returnUrl: "starter://auth/social/callback" }, "mobile", {}, ACTOR],
		calls: "execute",
		with: [
			sent(StartSocialSignInCommand, {
				actor: ACTOR,
				input: { provider: "APPLE", intent: { purpose: "SIGN_IN" }, clientType: "mobile", returnUrl: "starter://auth/social/callback" },
			}),
		],
	},
	{ handler: "returnByQuery", args: [ANSWER, REPLY, ACTOR], calls: "destination", with: [ACTOR, ANSWER], answer: "https://web.test/cb", replies: undefined },
	{ handler: "returnByFormPost", args: [ANSWER, REPLY, ACTOR], calls: "destination", with: [ACTOR, ANSWER], answer: "https://web.test/cb", replies: undefined },
	{
		handler: "complete",
		args: [PROOF, undefined, { client_type: "mobile" }, REQUEST, ACTOR],
		calls: "execute",
		with: [sent(CompleteSocialSignInCommand, { actor: ACTOR, input: { proof: PROOF, clientType: "mobile", device: DEVICE } })],
		// Completing is a sign-in: tracked as the `login` flow (without it, identifySubject() threw a 500).
		alsoRecords: [{ method: "recordFlow", matching: { flow: "login", clientType: "mobile", status: "succeeded" } }],
	},
	{
		handler: "startLink",
		args: [USER_ID, { provider: "GITHUB" }, "web", ACTOR],
		calls: "execute",
		with: [
			sent(StartSocialSignInCommand, { actor: ACTOR, input: { provider: "GITHUB", intent: { purpose: "LINK", userId: USER_ID }, clientType: "web", returnUrl: undefined } }),
		],
	},
	{
		handler: "completeLink",
		args: [USER_ID, PROOF, ACTOR],
		calls: "execute",
		with: [sent(CompleteSocialLinkCommand, { actor: ACTOR, input: { userId: USER_ID, proof: PROOF } })],
	},
	{ handler: "listIdentities", args: [USER_ID, ACTOR], calls: "list", with: [ACTOR, USER_ID] },
	{
		handler: "unlinkIdentity",
		args: [USER_ID, { identityId: "identity-1" }, ACTOR],
		calls: "execute",
		with: [sent(UnlinkSocialIdentityCommand, { actor: ACTOR, input: { userId: USER_ID, identityId: "identity-1" } })],
	},
]);

describe("SocialSignInController redirects", () => {
	it("sent both provider returns to the destination with 303 See Other", () => {
		expect(REPLY.redirects).toEqual([
			["https://web.test/cb", 303],
			["https://web.test/cb", 303],
		]);
	});
});
