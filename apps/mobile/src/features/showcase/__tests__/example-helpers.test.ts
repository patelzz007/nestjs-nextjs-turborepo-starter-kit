import FileIcon from "lucide-react-native/icons/file";
import FileTextIcon from "lucide-react-native/icons/file-text";

import { fileIcon, formatBytes } from "../examples/attachment/attachment-sample";
import { durationOf, toneOf } from "../examples/event-calendar/event-calendar-3";
import { parseName } from "../examples/data-grid/data-grid-31";
import { pickedText } from "../examples/filters/filters-3";
import { STATUSES } from "../examples/filters/filters-sample";
import { statusMessageFor } from "../examples/progress/progress-4";
import { feedbackLabel } from "../examples/questionnaire/questionnaire-5";
import { freePlanRule } from "../examples/questionnaire/questionnaire-6";
import { feedbackLabel as doFeedbackLabel } from "../examples/questionnaire/questionnaire-do-2";
import { evaluate } from "../examples/trace/trace-19";
import { selectedCount } from "../examples/data-table/data-table-4";
import { advance, stageOf } from "../examples/trace/trace-22";

const SAMPLE_START = new Date("2026-11-16T09:00:00Z");
const SEVEN_MINUTES_LATER = new Date("2026-11-16T09:07:00Z");
const HALF_AN_HOUR_LATER = new Date("2026-11-16T09:30:00Z");
const FULL_PERCENT = 100;
const TWO_AND_A_HALF_MB = 2_621_440;

const BLANK_ANSWER = { values: [], text: "", skipped: false };

describe.each([
	["questionnaire-5", feedbackLabel],
	["questionnaire-do-2", doFeedbackLabel],
])("the optional question's badge in %s", (_name, label) => {
	it("reads not answered until something is picked or typed", () => {
		expect(label(undefined)).toBe("Not answered");
		expect(label(BLANK_ANSWER)).toBe("Not answered");
	});

	it("reads skipped, or answered by a pick or by typing alone", () => {
		expect(label({ ...BLANK_ANSWER, skipped: true })).toBe("Skipped");
		expect(label({ ...BLANK_ANSWER, values: ["calendar"] })).toBe("Answered");
		expect(label({ ...BLANK_ANSWER, text: "More integrations" })).toBe("Answered");
	});
});

describe("example helpers", () => {
	it("counts every matching row once select-all spans the pages, else the selected ones", () => {
		expect(selectedCount([], { selectAllPages: true, totalMatchingRows: 42 })).toBe(42);
		expect(selectedCount([], { selectAllPages: false, totalMatchingRows: 42 })).toBe(0);
	});

	it("moves from encoding through each later step to done", () => {
		expect(stageOf(true, 0)).toBe("encode");
		expect(stageOf(false, 0)).toBe("thumbnails");
		expect(stageOf(false, 3)).toBe("done");
	});
	it("takes a typed product name trimmed, and turns a blank one down", () => {
		expect(parseName("  Desk lamp ")).toBe("Desk lamp");
		expect(parseName("   ")).toBeUndefined();
	});
	it("names two picks, counts the rest, and keeps a value no option names as it is", () => {
		expect(pickedText(STATUSES)(["todo", "done", "review"])).toBe("To Do, Done +1");
		expect(pickedText(STATUSES)(["archived"])).toBe("archived");
	});
	it("sends someone on the free plan who wants single sign-on back to the plan", () => {
		expect(freePlanRule({ plan: { ...BLANK_ANSWER, values: ["free"] }, sso: { ...BLANK_ANSWER, values: ["yes"] } })?.question).toBe("plan");
		expect(freePlanRule({ plan: { ...BLANK_ANSWER, values: ["free"] }, sso: { ...BLANK_ANSWER, values: ["no"] } })).toBeNull();
	});

	it("picks a file's glyph from its extension, and a plain file for anything else", () => {
		expect(fileIcon("Notes.MD")).toBe(FileTextIcon);
		expect(fileIcon("README")).toBe(FileIcon);
	});

	it("writes a file of a megabyte or more in megabytes", () => {
		expect(formatBytes(TWO_AND_A_HALF_MB)).toBe("2.5 MB");
	});

	it("says the download is complete once every stage is behind it", () => {
		expect(statusMessageFor(FULL_PERCENT)).toBe("Download complete!");
	});

	it("opens an event with no colour of its own in blue", () => {
		expect(toneOf(undefined)).toBe("blue");
		expect(toneOf("green")).toBe("green");
	});

	it("rounds an event's length the form cannot offer to an hour", () => {
		expect(durationOf({ id: "odd", title: "Odd length", start: SAMPLE_START, end: SEVEN_MINUTES_LATER })).toBe("60");
		expect(durationOf({ id: "half", title: "Half an hour", start: SAMPLE_START, end: HALF_AN_HOUR_LATER })).toBe("30");
	});

	it("starts every rendition from nothing when no progress is known yet", () => {
		const [hevc, h264, small] = advance([]);
		expect([hevc, h264, small]).toEqual([4, 7, 11]);
	});

	it("checks Maria against the billing settings until someone else is picked", () => {
		const evaluation = evaluate(null, null);
		expect(evaluation.member.value).toBe("maria");
		expect(evaluation.resource.value).toBe("billing");
	});
});
