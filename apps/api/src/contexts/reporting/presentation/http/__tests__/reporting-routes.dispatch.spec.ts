import { describe, expect, it } from "vitest";

import { callHandler, describeRoutes, mountWithRecorder, sent } from "../../../../../../e2e/support/controller-harness";
import { RecordingReply } from "../../../../../../e2e/support/fake-reply";
import { testRequest } from "../../../../../../e2e/support/http-execution-context";
import { ExportMerchantReportQuery } from "../../../application/queries/export-merchant-report/export-merchant-report.query";
import { ExportPlatformReportQuery } from "../../../application/queries/export-platform-report/export-platform-report.query";
import { GetMerchantAnalyticsQuery } from "../../../application/queries/get-merchant-analytics/get-merchant-analytics.query";
import { GetMerchantDashboardQuery } from "../../../application/queries/get-merchant-dashboard/get-merchant-dashboard.query";
import { RewardsAdminAnalyticsController } from "../admin-analytics.controller";
import { ConsumerAnalyticsController } from "../consumer-analytics.controller";
import { IntegrationAnalyticsController } from "../integration-analytics.controller";
import { TenantAnalyticsController } from "../tenant-analytics.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const MERCHANT = { tenantId: "org-1" };
const SLUG = { tenantSlug: "brew-and-bean" };
const QUERY = { from: 1_767_225_600_000, to: 1_767_830_400_000 };
const REQUEST = testRequest();
const FILE = { contentType: "text/csv", fileName: "rewards report.csv", body: Buffer.from("a,b") };

describeRoutes(RewardsAdminAnalyticsController, "controller", [
	{ handler: "getSales", args: [ACTOR, QUERY], calls: "adminSalesAnalytics", with: [ACTOR, QUERY] },
	{ handler: "getDashboard", args: [QUERY], calls: "adminDashboard", with: [QUERY] },
	{
		handler: "exportReport",
		args: [ACTOR, QUERY, REQUEST, new RecordingReply()],
		calls: "execute",
		with: [sent(ExportPlatformReportQuery, { actor: ACTOR, input: { query: QUERY, request: REQUEST } })],
		answer: FILE,
		replies: undefined,
	},
]);

describeRoutes(ConsumerAnalyticsController, "controller", [
	{ handler: "getAnalytics", args: [ACTOR, QUERY], calls: "customerAnalytics", with: [ACTOR, QUERY] },
	{ handler: "getAnalyticsDashboard", args: [ACTOR, QUERY], calls: "customerDashboard", with: [ACTOR, QUERY] },
]);

const MERCHANT_QUERY = { tenantId: MERCHANT.tenantId, query: QUERY };

describeRoutes(IntegrationAnalyticsController, "controller", [
	{ handler: "getAnalytics", args: [ACTOR, MERCHANT, QUERY], calls: "execute", with: [sent(GetMerchantAnalyticsQuery, { actor: ACTOR, input: MERCHANT_QUERY })] },
	{ handler: "getDashboard", args: [ACTOR, MERCHANT, QUERY], calls: "execute", with: [sent(GetMerchantDashboardQuery, { actor: ACTOR, input: MERCHANT_QUERY })] },
	{
		handler: "exportReport",
		args: [ACTOR, MERCHANT, QUERY, REQUEST, new RecordingReply()],
		calls: "execute",
		with: [sent(ExportMerchantReportQuery, { actor: ACTOR, input: { ...MERCHANT_QUERY, request: REQUEST } })],
		answer: FILE,
		replies: undefined,
	},
]);

describeRoutes(TenantAnalyticsController, "controller", [
	{ handler: "getAnalytics", args: [ACTOR, MERCHANT, SLUG, QUERY], calls: "execute", with: [sent(GetMerchantAnalyticsQuery, { actor: ACTOR, input: MERCHANT_QUERY })] },
	{ handler: "getDashboard", args: [ACTOR, MERCHANT, SLUG, QUERY], calls: "execute", with: [sent(GetMerchantDashboardQuery, { actor: ACTOR, input: MERCHANT_QUERY })] },
	{
		handler: "exportReport",
		args: [ACTOR, MERCHANT, SLUG, QUERY, REQUEST, new RecordingReply()],
		calls: "execute",
		with: [sent(ExportMerchantReportQuery, { actor: ACTOR, input: { ...MERCHANT_QUERY, request: REQUEST } })],
		answer: FILE,
		replies: undefined,
	},
]);

describe("report file responses", () => {
	it("send the report as an uncached, unsniffable attachment, with its name encoded for any browser", async () => {
		const mounted = await mountWithRecorder(TenantAnalyticsController, "controller");
		const reply = new RecordingReply();
		mounted.recorder.answer("execute", FILE);

		await callHandler(mounted.instance, "exportReport", [ACTOR, MERCHANT, SLUG, QUERY, REQUEST, reply]);

		expect(Object.fromEntries(reply.headers)).toEqual({
			"Content-Type": "text/csv",
			"Content-Disposition": `attachment; filename="rewards report.csv"; filename*=UTF-8''rewards%20report.csv`,
			"Cache-Control": "private, no-store, max-age=0",
			Pragma: "no-cache",
			"X-Content-Type-Options": "nosniff",
		});
		expect(reply.sentBody).toBe(FILE.body);
		await mounted.close();
	});
});
