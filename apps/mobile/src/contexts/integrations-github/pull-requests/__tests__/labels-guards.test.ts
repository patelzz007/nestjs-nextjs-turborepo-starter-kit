// The pull-request words end every switch in an exhaustiveness guard: the types make the default arm unreachable, so
// only a value from outside the types (a newer server, a corrupt cached response) reaches it. `z.custom` builds one
// without a cast, and each switch must refuse it loudly instead of returning nothing.
import { z } from "zod";

import type { GithubAccountStatus, GithubChecks, GithubMergeability, GithubReviewDecision, GithubTimelineEventKind } from "@workspace/shared";

import { accountRowValue, accountSummary, checksLine, eventSentence, mergeabilityLine, reviewLine } from "../labels";

const NOW_MS = 1_700_000_000_000;
const UNKNOWN_STATUS = z.custom<GithubAccountStatus>(() => true).parse({ status: "suspended" });

describe("pull-request label exhaustiveness guards", () => {
	it("refuses a timeline event it does not know", () => {
		expect(() => eventSentence(z.custom<GithubTimelineEventKind>(() => true).parse("pinned"), null)).toThrow('Unhandled timeline event: "pinned"');
	});

	it("refuses an account status it does not know", () => {
		expect(() => accountSummary(UNKNOWN_STATUS, NOW_MS)).toThrow('Unhandled GitHub account status: {"status":"suspended"}');
		expect(() => accountRowValue(UNKNOWN_STATUS)).toThrow('Unhandled GitHub account status: {"status":"suspended"}');
	});

	it("refuses checks it does not know", () => {
		expect(() => checksLine(z.custom<GithubChecks>(() => true).parse({ kind: "partial" }))).toThrow('Unhandled checks: {"kind":"partial"}');
		expect(() => checksLine(z.custom<GithubChecks>(() => true).parse({ kind: "summary", state: "queued", failed: 0, pending: 0, successful: 0, skipped: 0 }))).toThrow(
			'Unhandled checks state: "queued"',
		);
	});

	it("refuses a mergeability or review decision it does not know", () => {
		expect(() => mergeabilityLine(z.custom<GithubMergeability>(() => true).parse("blocked"))).toThrow('Unhandled mergeability: "blocked"');
		expect(() => reviewLine(z.custom<GithubReviewDecision>(() => true).parse("dismissed"))).toThrow('Unhandled review decision: "dismissed"');
	});
});
