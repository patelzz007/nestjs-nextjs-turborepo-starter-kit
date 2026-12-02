import { render, screen } from "@testing-library/react-native";
import * as React from "react";

import { ShowcaseGuidance } from "../showcase-component-screen";
import type { ShowcaseOverview } from "../showcase-content";
import { MissingShowcaseFeaturesError } from "../showcase-errors";
import { loadShowcaseApi, loadShowcaseContent, loadShowcaseFeatureSet } from "../showcase-loaders";

describe("the showcase's generated modules, by slug", () => {
	it("load a catalog component's features, content and API reference", async () => {
		const featureSet = await loadShowcaseFeatureSet("button");
		expect(featureSet.features).toEqual(expect.arrayContaining([expect.objectContaining({ anchor: "default" })]));
		const content = await loadShowcaseContent("button");
		expect(content?.overview.whenToUse).toEqual(expect.any(Array));
		await expect(loadShowcaseApi("button")).resolves.toEqual(expect.arrayContaining([expect.objectContaining({ name: "Button" })]));
	});

	it("reject for a component the generator has no features for, and read its missing content and API reference as none yet", async () => {
		await expect(loadShowcaseFeatureSet("no-such-component")).rejects.toStrictEqual(new MissingShowcaseFeaturesError("no-such-component"));
		await expect(loadShowcaseContent("no-such-component")).resolves.toBeNull();
		await expect(loadShowcaseApi("no-such-component")).resolves.toStrictEqual([]);
	});
});

describe("ShowcaseGuidance", () => {
	const OVERVIEW: ShowcaseOverview = { whenToUse: ["To act"], whenNotToUse: ["To navigate"], notes: ["Keep labels short"], body: "", faq: [] };

	it("shows when to use the component, when not to, and its notes", async () => {
		await render(<ShowcaseGuidance overview={OVERVIEW} />);

		expect(screen.getByText("When to use")).toBeOnTheScreen();
		expect(screen.getByText("When not to use")).toBeOnTheScreen();
		expect(screen.getByText("Notes")).toBeOnTheScreen();
	});

	it("leaves the Notes panel out when there is nothing to note", async () => {
		await render(<ShowcaseGuidance overview={{ ...OVERVIEW, notes: [] }} />);

		expect(screen.getByText("When to use")).toBeOnTheScreen();
		expect(screen.queryByText("Notes")).toBeNull();
	});
});
