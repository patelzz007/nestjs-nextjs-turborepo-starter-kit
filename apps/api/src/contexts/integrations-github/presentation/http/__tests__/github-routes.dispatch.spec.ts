import { describe, expect, it } from "vitest";

import { callHandler, describeRoutes, mountWithRecorder, sent, type MessageClass } from "../../../../../../e2e/support/controller-harness";
import { RecordingReply } from "../../../../../../e2e/support/fake-reply";
import { AttachPullRequestPictureCommand } from "../../../application/commands/attach-pull-request-picture/attach-pull-request-picture.command";
import { CommentOnPullRequestCommand } from "../../../application/commands/comment-on-pull-request/comment-on-pull-request.command";
import { DisableLiveUpdatesCommand } from "../../../application/commands/disable-live-updates/disable-live-updates.command";
import { EnableLiveUpdatesCommand } from "../../../application/commands/enable-live-updates/enable-live-updates.command";
import { LinkGithubAccountCommand } from "../../../application/commands/link-github-account/link-github-account.command";
import { MergePullRequestCommand } from "../../../application/commands/merge-pull-request/merge-pull-request.command";
import { RecordGithubWebhookDeliveryCommand } from "../../../application/commands/record-github-webhook-delivery/record-github-webhook-delivery.command";
import { SetPullRequestReactionCommand } from "../../../application/commands/set-pull-request-reaction/set-pull-request-reaction.command";
import { SubmitPullRequestReviewCommand } from "../../../application/commands/submit-pull-request-review/submit-pull-request-review.command";
import { UnlinkGithubAccountCommand } from "../../../application/commands/unlink-github-account/unlink-github-account.command";
import { GetContentEditHistoryQuery } from "../../../application/queries/get-content-edit-history/get-content-edit-history.query";
import { GetPullRequestCommitQuery } from "../../../application/queries/get-pull-request-commit/get-pull-request-commit.query";
import { GetPullRequestCommitsQuery } from "../../../application/queries/get-pull-request-commits/get-pull-request-commits.query";
import { GetPullRequestDetailQuery } from "../../../application/queries/get-pull-request-detail/get-pull-request-detail.query";
import { GetPullRequestFilesQuery } from "../../../application/queries/get-pull-request-files/get-pull-request-files.query";
import { GetPullRequestReviewThreadsQuery } from "../../../application/queries/get-pull-request-review-threads/get-pull-request-review-threads.query";
import { GetPullRequestStatusQuery } from "../../../application/queries/get-pull-request-status/get-pull-request-status.query";
import { GetPullRequestTimelineQuery } from "../../../application/queries/get-pull-request-timeline/get-pull-request-timeline.query";
import { GetRepositoryPictureQuery } from "../../../application/queries/get-repository-picture/get-repository-picture.query";
import { GetUploadedPictureQuery } from "../../../application/queries/get-uploaded-picture/get-uploaded-picture.query";
import { ListPullRequestsQuery } from "../../../application/queries/list-pull-requests/list-pull-requests.query";
import { GithubAccountController } from "../github-account.controller";
import { GithubContentEditsController } from "../github-content-edits.controller";
import { GithubLiveUpdatesController } from "../github-live-updates.controller";
import { GithubPicturesController } from "../github-pictures.controller";
import { GithubPullRequestsController } from "../github-pull-requests.controller";
import { GithubWebhookController } from "../github-webhook.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const PULL = { owner: "acme", repository: "storefront", number: 42 };
const REPOSITORY = { owner: "acme", repository: "storefront" };
const CURSOR = { cursor: "Y3Vyc29yOjE=" };

/** `execute` on the command or query bus with `type` built from the route's actor and `input`. */
function executes(type: MessageClass, input: object): readonly object[] {
	return [sent(type, { actor: ACTOR, input })];
}

describeRoutes(GithubAccountController, "controller", [
	{ handler: "status", args: [ACTOR], calls: "status", with: [ACTOR] },
	{ handler: "link", args: [ACTOR, { token: "github_pat_1" }], calls: "execute", with: executes(LinkGithubAccountCommand, { token: "github_pat_1" }) },
	{ handler: "unlink", args: [ACTOR], calls: "execute", with: [sent(UnlinkGithubAccountCommand, { actor: ACTOR })] },
]);

describeRoutes(GithubPullRequestsController, "controller", [
	{ handler: "list", args: [ACTOR, { filter: "created" }], calls: "execute", with: executes(ListPullRequestsQuery, { filter: "created" }) },
	{ handler: "detail", args: [ACTOR, PULL], calls: "execute", with: executes(GetPullRequestDetailQuery, PULL) },
	{ handler: "timeline", args: [ACTOR, PULL, CURSOR], calls: "execute", with: executes(GetPullRequestTimelineQuery, { params: PULL, cursor: CURSOR.cursor }) },
	{ handler: "commits", args: [ACTOR, PULL, CURSOR], calls: "execute", with: executes(GetPullRequestCommitsQuery, { params: PULL, cursor: CURSOR.cursor }) },
	{ handler: "status", args: [ACTOR, PULL], calls: "execute", with: executes(GetPullRequestStatusQuery, PULL) },
	{ handler: "commit", args: [ACTOR, { ...PULL, sha: "abc123" }], calls: "execute", with: executes(GetPullRequestCommitQuery, { ...PULL, sha: "abc123" }) },
	{
		handler: "addComment",
		args: [ACTOR, PULL, { body: "Looks good" }],
		calls: "execute",
		with: executes(CommentOnPullRequestCommand, { params: PULL, comment: { body: "Looks good" } }),
	},
	{
		handler: "submitReview",
		args: [ACTOR, PULL, { event: "APPROVE" }],
		calls: "execute",
		with: executes(SubmitPullRequestReviewCommand, { params: PULL, review: { event: "APPROVE" } }),
	},
	{ handler: "merge", args: [ACTOR, PULL, { method: "squash" }], calls: "execute", with: executes(MergePullRequestCommand, { params: PULL, merge: { method: "squash" } }) },
	{
		handler: "attachPicture",
		args: [ACTOR, PULL, { fileId: "file-1" }],
		calls: "execute",
		with: executes(AttachPullRequestPictureCommand, { params: PULL, picture: { fileId: "file-1" } }),
	},
	{
		handler: "setReaction",
		args: [ACTOR, PULL, { content: "HEART", on: true }],
		calls: "execute",
		with: executes(SetPullRequestReactionCommand, { params: PULL, reaction: { content: "HEART", on: true } }),
	},
	{ handler: "files", args: [ACTOR, PULL, { page: 2 }], calls: "execute", with: executes(GetPullRequestFilesQuery, { params: PULL, page: 2 }) },
	{ handler: "reviewThreads", args: [ACTOR, PULL], calls: "execute", with: executes(GetPullRequestReviewThreadsQuery, PULL) },
]);

describeRoutes(GithubContentEditsController, "controller", [
	{ handler: "contentEdits", args: [ACTOR, { nodeId: "IC_1" }], calls: "execute", with: executes(GetContentEditHistoryQuery, { nodeId: "IC_1" }) },
]);

describeRoutes(GithubLiveUpdatesController, "controller", [
	{ handler: "enable", args: [ACTOR, REPOSITORY], calls: "execute", with: executes(EnableLiveUpdatesCommand, REPOSITORY) },
	{ handler: "disable", args: [ACTOR, REPOSITORY], calls: "execute", with: executes(DisableLiveUpdatesCommand, REPOSITORY) },
]);

/** A signed GitHub delivery as Fastify hands it over: the raw bytes, and header names in any case. */
const DELIVERY = { rawBody: Buffer.from('{"action":"opened"}'), headers: { "X-GitHub-Event": "pull_request" } };

describeRoutes(GithubWebhookController, "controller", [
	{
		handler: "receive",
		args: [ACTOR, DELIVERY],
		calls: "execute",
		with: executes(RecordGithubWebhookDeliveryCommand, { request: { rawBody: DELIVERY.rawBody, headers: { "x-github-event": "pull_request" } } }),
		answer: "recorded",
		replies: { received: true, outcome: "recorded" },
	},
]);

describe("GithubWebhookController.info", () => {
	it("tells a browser that the receiver takes signed POSTs from GitHub", async () => {
		const mounted = await mountWithRecorder(GithubWebhookController, "controller");

		expect(mounted.instance.info().message).toContain("GitHub POSTs signed deliveries here");
		await mounted.close();
	});
});

const PICTURE = { bytes: Buffer.from("png"), mimeType: "image/png" };

describeRoutes(GithubPicturesController, "controller", [
	{
		handler: "file",
		args: [ACTOR, { ...REPOSITORY, path: "docs/screen.png" }, new RecordingReply()],
		calls: "execute",
		with: executes(GetRepositoryPictureQuery, { ...REPOSITORY, path: "docs/screen.png" }),
		answer: PICTURE,
		replies: undefined,
	},
	{
		handler: "upload",
		args: [ACTOR, { attachmentId: "attachment-1" }, { node: "IC_1" }, new RecordingReply()],
		calls: "execute",
		with: executes(GetUploadedPictureQuery, { attachmentId: "attachment-1", nodeId: "IC_1" }),
		answer: PICTURE,
		replies: undefined,
	},
]);

describe("GithubPicturesController responses", () => {
	it("sends a picture as itself, sandboxed, unsniffable and privately cached for an hour", async () => {
		const mounted = await mountWithRecorder(GithubPicturesController, "controller");
		const reply = new RecordingReply();
		mounted.recorder.answer("execute", PICTURE);

		await callHandler(mounted.instance, "file", [ACTOR, { ...REPOSITORY, path: "docs/screen.png" }, reply]);

		expect(Object.fromEntries(reply.headers)).toEqual({
			"Content-Type": "image/png",
			"X-Content-Type-Options": "nosniff",
			"Content-Security-Policy": "default-src 'none'; sandbox",
			"Cache-Control": "private, max-age=3600",
		});
		expect(reply.sentBody).toBe(PICTURE.bytes);
		await mounted.close();
	});
});
