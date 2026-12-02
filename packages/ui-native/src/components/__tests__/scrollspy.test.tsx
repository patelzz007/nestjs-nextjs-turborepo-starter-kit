import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text } from "react-native";

import { Scrollspy, sectionInView } from "../scrollspy";

const BODY = "Body";

/** The nearest view of a host type around an element: layout and scroll are fired on their own view, as they do not bubble. */
function ancestorOfType<TElement extends { readonly parent: TElement | null; readonly type: string }>(element: TElement, type: string): TElement {
	if (element.type === type) {
		return element;
	}
	if (element.parent === null) {
		throw new Error(`The element is not inside a ${type}.`);
	}
	return ancestorOfType(element.parent, type);
}

describe("Scrollspy", () => {
	it("knows the section in view", () => {
		expect(sectionInView([0, 300, 600], 0)).toBe(0);
		expect(sectionInView([0, 300, 600], 290)).toBe(1);
		expect(sectionInView([0, 300, 600], 900)).toBe(2);
	});

	it("highlights the section scrolled to, and scrolls to a tapped one", async () => {
		const onActiveChange = jest.fn();
		await render(
			<Scrollspy
				navigation="horizontal"
				onActiveChange={onActiveChange}
				sections={[
					{ key: "intro", label: "Intro", content: <Text>{BODY}</Text> },
					{ key: "usage", label: "Usage", content: <Text>{BODY}</Text> },
				]}
			/>,
		);
		await fireEvent.press(screen.getByRole("link", { name: "Usage" }));
		expect(screen.getByRole("link", { name: "Usage" })).toBeSelected();
		expect(screen.getAllByRole("header")).toHaveLength(2);
	});

	it("follows the scroll through the measured sections, telling which one is in view once each time it changes", async () => {
		const onActiveChange = jest.fn();
		await render(
			<Scrollspy
				onActiveChange={onActiveChange}
				sections={[
					{ key: "intro", label: "Intro", content: <Text>{BODY}</Text> },
					{ key: "usage", label: "Usage", content: <Text>{BODY}</Text> },
				]}
			/>,
		);
		// Each section lays out on its own view; the panel scrolls on the scroll view around them.
		const intro = ancestorOfType(screen.getByRole("header", { name: "Intro" }), "View");
		const usage = ancestorOfType(screen.getByRole("header", { name: "Usage" }), "View");
		await fireEvent(intro, "layout", { nativeEvent: { layout: { y: 0 } } });
		await fireEvent(usage, "layout", { nativeEvent: { layout: { y: 300 } } });

		const panel = ancestorOfType(usage, "RCTScrollView");
		await fireEvent.scroll(panel, { nativeEvent: { contentOffset: { y: 320 } } });
		await fireEvent.scroll(panel, { nativeEvent: { contentOffset: { y: 340 } } });

		expect(onActiveChange.mock.calls).toEqual([["usage"]]);
		expect(screen.getByRole("link", { name: "Usage" })).toBeSelected();
		await fireEvent.press(screen.getByRole("link", { name: "Intro" }));
		expect(screen.getByRole("link", { name: "Intro" })).toBeSelected();
	});
});
