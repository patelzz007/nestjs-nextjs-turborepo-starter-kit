import { fireEvent, render, screen } from "@testing-library/react-native";
import { GithubPullRequestSummarySchema } from "@workspace/shared";
import * as React from "react";

import { githubPullRequestJson, NOW_MS } from "../../../../../test/fixtures";
import { LIVE_UPDATES_RECONNECTING_DETAIL, LiveUpdatesRow } from "../live-updates-row";
import { PullRequestRow } from "../pull-request-row";
import type { PullRequestLiveUpdates } from "../use-pull-request-live-updates";

describe("PullRequestRow", () => {
	it("names the review decision, and leaves out comments and labels a pull request has none of", async () => {
		const pullRequest = GithubPullRequestSummarySchema.parse(githubPullRequestJson(7, { reviewDecision: "approved", commentCount: 0, labels: [] }));
		const onOpen = jest.fn();
		await render(<PullRequestRow pullRequest={pullRequest} nowMs={NOW_MS} onOpen={onOpen} />);

		expect(screen.getByText("Changes approved")).toBeOnTheScreen();
		expect(screen.queryByLabelText(/comments$/u)).toBeNull();
		expect(screen.queryByText("bug")).toBeNull();
		await fireEvent.press(screen.getByText("Pull request 7"));
		expect(onOpen).toHaveBeenCalledWith(pullRequest);
	});
});

describe("LiveUpdatesRow", () => {
	it("says the stream is reconnecting while it is", async () => {
		const liveUpdates: PullRequestLiveUpdates = { status: "enabled", connection: "reconnecting", isChanging: false, turnOn: jest.fn(), turnOff: jest.fn() };
		await render(<LiveUpdatesRow liveUpdates={liveUpdates} />);

		expect(screen.getByLabelText(`Live updates on. ${LIVE_UPDATES_RECONNECTING_DETAIL}`)).toBeOnTheScreen();
		expect(screen.getByText(LIVE_UPDATES_RECONNECTING_DETAIL, { includeHiddenElements: true })).toBeOnTheScreen();
	});
});
