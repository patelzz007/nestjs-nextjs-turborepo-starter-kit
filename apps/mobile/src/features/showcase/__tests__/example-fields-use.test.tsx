import type { FilterOperator } from "@workspace/ui-kit-logic";
import { DEFAULT_FILTER_LABELS, type FilterBarEditorProps, type FilterBarField } from "@workspace/ui-native/lib/filters";
import type { UploadFile } from "@workspace/ui-native/lib/use-file-upload";
import { render, screen } from "@testing-library/react-native";
import * as React from "react";

import { TwoLines } from "../examples/cascader/cascader-6";
import { ZoneSummary } from "../examples/cascader/cascader-18";
import { GroupAndDot } from "../examples/cascader/cascader-19";
import { PersonSummary } from "../examples/data-grid/data-grid-sample";
import { DATA_GRID_SAMPLE_PEOPLE, type DataGridSamplePerson, getDataGridSampleInitials } from "../examples/data-grid/data-grid-sample-people";
import { Suggestion } from "../examples/emoji-picker/emoji-picker-6";
import { UploadCard } from "../examples/file-upload/file-upload-5";
import { rowOf } from "../examples/file-upload/file-upload-6";
import { ChannelEditor, PriorityEditor, TagEditor } from "../examples/filters/filters-8";

/** A file the picker told nothing about: no size, no type, no progress yet. */
const UNKNOWN_FILE: UploadFile = { id: "a", name: "notes.bin", size: null, mimeType: null, uri: "file:///notes.bin", status: "uploading", progress: null, error: null };

const NOTHING_VISIBLE = /\S/u;
const IS: FilterOperator = { value: "is", label: "is" };
const NO_OPTIONS: FilterBarField = { id: "empty", label: "Empty" };
const BARE_CHANNELS: FilterBarField = { id: "channel", label: "Channel", options: [{ value: "email", label: "Email" }] };
const ignoreChange = jest.fn();

/** The grid samples' first person. */
function firstSamplePerson(): DataGridSamplePerson {
	const [person] = DATA_GRID_SAMPLE_PEOPLE;
	if (person === undefined) {
		throw new Error("The data grid samples list no people.");
	}
	return person;
}

function editorProps(field: FilterBarField): FilterBarEditorProps {
	return { field, operator: IS, value: undefined, onValueChange: ignoreChange, labels: DEFAULT_FILTER_LABELS };
}

describe("the cascader examples' fields, with nothing picked", () => {
	it("leaves the two-line field blank", async () => {
		await render(TwoLines([]));
		expect(screen.queryByText(NOTHING_VISIBLE)).toBeNull();
	});

	it("leaves the group-and-dot field blank, with no dot", async () => {
		await render(GroupAndDot([]));
		expect(screen.queryByText(NOTHING_VISIBLE)).toBeNull();
	});

	it("counts a pick with no region without naming one", async () => {
		await render(ZoneSummary([[{ value: "eu", label: "Europe" }]]));
		expect(screen.getByText(" · 1 countries")).toBeOnTheScreen();
	});
});

describe("the filter examples' editors, for a field with no options", () => {
	it("offers no priorities", async () => {
		await render(<PriorityEditor {...editorProps(NO_OPTIONS)} />);
		expect(screen.queryByText("Low")).toBeNull();
	});

	it("offers no channels, and lists a channel with no description by its name alone", async () => {
		await render(<ChannelEditor {...editorProps(NO_OPTIONS)} />);
		expect(screen.queryByText("Email")).toBeNull();
		await render(<ChannelEditor {...editorProps(BARE_CHANNELS)} />);
		expect(screen.getByText("Email")).toBeOnTheScreen();
	});

	it("offers no tags", async () => {
		await render(<TagEditor {...editorProps(NO_OPTIONS)} />);
		expect(screen.queryByText("Bug")).toBeNull();
	});
});

describe("the data grid samples' person", () => {
	it("shows a person's name without their email unless asked", async () => {
		const person = firstSamplePerson();
		await render(<PersonSummary person={person} />);
		expect(screen.getByText(person.name)).toBeOnTheScreen();
		expect(screen.queryByText(person.email)).toBeNull();
	});

	it("makes initials from the first letter of every word", () => {
		expect(getDataGridSampleInitials("Ada Mae Lovelace")).toBe("AML");
	});
});

describe("the emoji shortcode example's suggestion", () => {
	it("falls back to the emoji's id for an emoji with no shortcode", async () => {
		await render(<Suggestion emoji={{ id: "party", emoji: "🎉", label: "party", tags: [], shortcodes: [], category: "custom" }} onPick={ignoreChange} />);
		expect(screen.getByText(":party:")).toBeOnTheScreen();
	});
});

describe("the file upload examples, for a file the picker told nothing about", () => {
	it("shows the upload starting from nothing, with no size", async () => {
		await render(<UploadCard file={UNKNOWN_FILE} />);
		expect(screen.getByLabelText("Uploading notes.bin")).toBeOnTheScreen();
	});

	it("says the upload failed when no reason was given", async () => {
		await render(<UploadCard file={{ ...UNKNOWN_FILE, status: "error" }} />);
		expect(screen.getByText("The upload failed.")).toBeOnTheScreen();
	});

	it("lists it with dashes for its type and size, at nought percent", () => {
		expect(rowOf(UNKNOWN_FILE).cells).toEqual({ name: "notes.bin", type: "—", size: "—", status: "0%" });
	});
});
