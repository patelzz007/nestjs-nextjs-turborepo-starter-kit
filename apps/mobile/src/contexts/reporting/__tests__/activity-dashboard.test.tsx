import { render, screen } from "@testing-library/react-native";
import * as React from "react";

import { ActivityDashboard } from "../activity-dashboard";
import { activityRangeOf, DEFAULT_ACTIVITY_SELECTION } from "../activity-range";
import { compare, sampleActivityDashboard } from "../sample-dashboard";
import { sampleActivityInsights } from "../sample-insights";

const RANGE = activityRangeOf("last30Days", "2026-10-12");
const DASHBOARD = sampleActivityDashboard(RANGE);
const INSIGHTS = sampleActivityInsights(RANGE);

describe("ActivityDashboard", () => {
	it("says there is nothing yet when the range has no visits, claims or referrals", async () => {
		const none = compare(0, 0);
		const quiet = { ...DASHBOARD, totals: { ...DASHBOARD.totals, visits: none, claims: none, referralsSent: none } };
		await render(<ActivityDashboard dashboard={quiet} insights={INSIGHTS} selection={DEFAULT_ACTIVITY_SELECTION} />);

		expect(screen.getByText("No activity in this range yet. Visits, rewards and referrals will show up here.")).toBeOnTheScreen();
	});

	it("explains each section that has nothing to list", async () => {
		const bare = { ...DASHBOARD, spendingByMerchant: [], spendingByCategory: [] };
		await render(<ActivityDashboard dashboard={bare} insights={{ ...INSIGHTS, stampCards: [], recentVisits: [] }} selection={DEFAULT_ACTIVITY_SELECTION} />);

		expect(screen.getByText("No shop visits in this range.")).toBeOnTheScreen();
		expect(screen.getByText("No spending in this range.")).toBeOnTheScreen();
		expect(screen.getByText("No stamps collected yet.")).toBeOnTheScreen();
		expect(screen.getByText("No visits in this range.")).toBeOnTheScreen();
	});
});
