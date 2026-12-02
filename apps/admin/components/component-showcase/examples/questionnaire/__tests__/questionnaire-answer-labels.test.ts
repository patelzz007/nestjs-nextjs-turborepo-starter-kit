// The questionnaires' summary labels for a submitted answer: a choice reads as its label, a missing or blank answer
// as "not answered", and where a question also takes a written note, the note as typed.
import { describe, expect, it } from "vitest";

import { labelOf as labelOf1 } from "../questionnaire-1";
import { labelOf as labelOf2 } from "../questionnaire-2";
import { answerLabel as answerLabel3 } from "../questionnaire-3";
import { answerLabel as answerLabel5 } from "../questionnaire-5";
import { labelOf as labelOf6 } from "../questionnaire-6";
import { labelOf as labelOf7 } from "../questionnaire-7";

type Label = (options: readonly { readonly value: string; readonly label: string }[], value: FormDataEntryValue | null) => string;

const OPTIONS: readonly { readonly value: string; readonly label: string }[] = [{ value: "weekly", label: "Every week" }];

const CHOICE_ONLY: readonly (readonly [string, Label])[] = [
	["questionnaire-1", labelOf1],
	["questionnaire-2", labelOf2],
	["questionnaire-6", labelOf6],
	["questionnaire-7", labelOf7],
];

const WITH_NOTE: readonly (readonly [string, Label])[] = [
	["questionnaire-3", answerLabel3],
	["questionnaire-5", answerLabel5],
];

describe("questionnaire answer labels", () => {
	it.each(CHOICE_ONLY)("%s reads a choice by its label, and anything else as not answered", (_name: string, label: Label) => {
		expect(label(OPTIONS, "weekly")).toBe("Every week");
		expect(label(OPTIONS, null)).toBe(label(OPTIONS, "no-such-choice"));
		expect(label(OPTIONS, null)).not.toBe("Every week");
	});

	it.each(WITH_NOTE)("%s reads a choice by its label, a note as typed, and a blank as not answered", (_name: string, label: Label) => {
		expect(label(OPTIONS, "weekly")).toBe("Every week");
		expect(label(OPTIONS, "Only after releases")).toBe("Only after releases");
		expect(label(OPTIONS, "   ")).toBe(label(OPTIONS, null));
		expect(label(OPTIONS, null)).not.toBe("");
	});
});
