import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react-native";
import * as React from "react";
import { Linking, Text } from "react-native";

import { codeLinesOf, FeatureCode, loadHighlightedCode } from "../feature-code";
import { SHOWCASE_CODE } from "../generated/code";
import { anchorOf } from "../showcase-anchor";
import type { ApiEntry } from "../showcase-api";
import { ShowcaseApiReference } from "../showcase-api-reference";
import { PREVIEW_BATCH, useProgressiveCount } from "../showcase-feature-list";
import { codeRoleAt, decodeHighlightedCode, TOKEN_SEPARATOR } from "../showcase-code";
import { showcaseHrefOf } from "../showcase-links";
import { ShowcaseMarkdown } from "../showcase-markdown";
import { SHOWCASE_ROUTES } from "../showcase-routes";
import { groupShowcaseResults } from "../showcase-search";
import type { ShowcaseSearchEntry } from "../showcase-search-index";
import { docsFencesOf } from "../showcase-docs-screen";
import { API_FENCE, EXAMPLE_FENCE } from "../showcase-fences";
import { useLoaded } from "../use-loaded";

/** Where a link in the showcase's Markdown takes the reader: recorded, never followed. */
const mockPush = jest.fn<undefined, [string]>();

jest.mock("expo-router", (): { readonly useRouter: () => { readonly push: typeof mockPush } } => ({
	useRouter: (): { readonly push: typeof mockPush } => ({ push: mockPush }),
}));

/** Every block and inline the showcase's Markdown draws. */
const EVERY_KIND = [
	"# Title",
	"",
	"#### Small heading",
	"",
	"###### Smallest heading with ![an icon](/icon.png)",
	"",
	"Some **bold**, *slanted* and ~~struck~~ text with `code`, a line  ",
	"break and ![a diagram](/diagram.png).",
	"",
	"See [Button](/showcase/button), [MDN](https://developer.mozilla.org) and [mail](mailto:team@example.com).",
	"",
	"3. third",
	"4. fourth",
	"",
	"> Quoted",
	"",
	"---",
	"",
	"![Wide picture](/wide.png)",
	"",
	"| Prop | Type |",
	"| --- | --- |",
	"| size | `md` |",
	"",
	"```tsx",
	"const a = 1;",
	"```",
	"",
	"```",
	"plain",
	"```",
].join("\n");

/** The docs' API fence, drawn by the test as a line of text. */
const API_FENCES = { [API_FENCE]: (): React.ReactNode => <Text>API here</Text> };

describe("anchorOf", () => {
	it("makes a label into a URL-safe id", () => {
		expect(anchorOf("Diagnostics & Actions")).toBe("diagnostics-actions");
		expect(anchorOf("  Before / After ")).toBe("before-after");
	});
});

describe("the code colouring", () => {
	it("decodes the generator's compact lines into tokens with their roles", () => {
		const encoded = `1const${TOKEN_SEPARATOR}0 x = ${TOKEN_SEPARATOR}31\n\n5// done`;
		expect(decodeHighlightedCode(encoded)).toStrictEqual([
			[
				{ role: "keyword", text: "const" },
				{ role: "plain", text: " x = " },
				{ role: "constant", text: "1" },
			],
			[],
			[{ role: "comment", text: "// done" }],
		]);
		expect(codeLinesOf(`2run`)).toStrictEqual([[{ role: "function", text: "run" }]]);
	});

	it("reads an unknown role as plain", () => {
		expect(codeRoleAt(42)).toBe("plain");
	});

	it("loads a component's colouring once, and none for a component it does not have", async () => {
		const first = loadHighlightedCode("button");
		expect(loadHighlightedCode("button")).toBe(first);
		expect((await first).get("button-1")).toEqual(expect.stringContaining("Button"));
		expect((await loadHighlightedCode("no-such-thing")).size).toBe(0);
	});
});

describe("FeatureCode", () => {
	async function settle(): Promise<void> {
		await act(async (): Promise<void> => {
			await Promise.resolve();
		});
	}

	it("keeps an example its component has no colouring for readable, uncoloured", async () => {
		await render(<FeatureCode slug="no-colouring" file="no-colouring-1" source={"const plain = 1;\n"} testID="code" />);
		await settle();

		expect(screen.getByText("no-colouring-1.tsx")).toBeOnTheScreen();
		expect(within(screen.getByTestId("code")).getByText("const plain = 1;")).toBeOnTheScreen();
	});

	it("keeps the code readable, uncoloured, when its colouring cannot load", async () => {
		const failingLoad = (): Promise<ReadonlyMap<string, string>> => Promise.reject(new Error("chunk failed"));
		jest.spyOn(SHOWCASE_CODE, "get").mockReturnValueOnce(failingLoad);
		await render(<FeatureCode slug="failing-colouring" file="failing-colouring-1" source="const plain = 2;" testID="code" />);
		await settle();

		expect(within(screen.getByTestId("code")).getByText("const plain = 2;")).toBeOnTheScreen();
	});
});

describe("showcaseHrefOf", () => {
	it("opens showcase links in the app, and leaves every other link alone", () => {
		expect(showcaseHrefOf("/showcase")).toBe(SHOWCASE_ROUTES.index);
		expect(showcaseHrefOf("/showcase/button")).toStrictEqual(SHOWCASE_ROUTES.component("button"));
		expect(showcaseHrefOf("/showcase/button/docs")).toStrictEqual(SHOWCASE_ROUTES.docs("button"));
		expect(showcaseHrefOf("/showcase/button#loading-state")).toStrictEqual(SHOWCASE_ROUTES.feature("button", "loading-state"));
		expect(showcaseHrefOf("/showcase/no-such-thing")).toBeNull();
		expect(showcaseHrefOf("https://reui.io")).toBeNull();
	});
});

describe("groupShowcaseResults", () => {
	it("splits results into components and features, leaving empty groups out", () => {
		const entry = (kind: ShowcaseSearchEntry["kind"], key: string): ShowcaseSearchEntry => ({
			kind,
			key,
			title: key,
			componentName: "C",
			familyTitle: "F",
			href: "/",
			haystack: key,
		});
		expect(groupShowcaseResults([entry("feature", "a")]).map((group) => group.title)).toStrictEqual(["Features"]);
		expect(groupShowcaseResults([entry("feature", "a"), entry("component", "b")]).map((group) => group.title)).toStrictEqual(["Components", "Features"]);
	});
});

describe("useProgressiveCount", () => {
	it("mounts a batch at first, at least up to the linked one, then a batch a frame until all are", async () => {
		jest.useFakeTimers();
		try {
			const total = PREVIEW_BATCH * 2 + 1;
			const { result, unmount } = await renderHook(() => useProgressiveCount(total, PREVIEW_BATCH + 1));
			expect(result.current).toBe(PREVIEW_BATCH + 1);
			await act((): void => {
				jest.runOnlyPendingTimers();
			});
			expect(result.current).toBe(total);
			await unmount();

			const small = await renderHook(() => useProgressiveCount(2, 0));
			expect(small.result.current).toBe(2);
		} finally {
			jest.useRealTimers();
		}
	});

	it("stops counting when the page is gone", async () => {
		jest.useFakeTimers();
		try {
			const { result, unmount } = await renderHook(() => useProgressiveCount(PREVIEW_BATCH * 3, 0));
			expect(result.current).toBe(PREVIEW_BATCH);
			await unmount();
			await act((): void => {
				jest.runOnlyPendingTimers();
			});
			expect(result.current).toBe(PREVIEW_BATCH);
		} finally {
			jest.useRealTimers();
		}
	});
});

describe("ShowcaseApiReference", () => {
	it("says so when there is nothing to document", async () => {
		await render(<ShowcaseApiReference entries={[]} />);
		expect(screen.getByText("This component exports nothing to document.")).toBeOnTheScreen();
	});

	it("draws a hook's signature, and leaves out what an entry does not have", async () => {
		const hook: ApiEntry = {
			name: "useThing",
			kind: "hook",
			module: "@workspace/ui-native/lib/thing",
			description: "",
			props: [],
			inherits: [],
			signature: "useThing(): Thing",
		};
		const component: ApiEntry = {
			name: "Thing",
			kind: "component",
			module: "@workspace/ui-native/components/thing",
			description: "Draws a thing.",
			props: [{ name: "size", type: '"sm" | "md"', defaultValue: null, description: "", required: true }],
			inherits: ["React Native view props"],
			signature: null,
		};
		await render(<ShowcaseApiReference entries={[hook, component]} />);
		expect(screen.getByText("useThing(): Thing")).toBeOnTheScreen();
		expect(screen.getByText("Draws a thing.")).toBeOnTheScreen();
		expect(screen.getByText("Required")).toBeOnTheScreen();
		expect(screen.queryByText(/^Default: /u)).toBeNull();
		expect(screen.getByText("Also accepts: React Native view props.")).toBeOnTheScreen();
		expect(within(screen.getByTestId("showcase-api-usething")).queryByText(/^Also accepts/u)).toBeNull();
	});
});

describe("ShowcaseMarkdown", () => {
	it("draws headings, lists, inline code and links, and the showcase's own fences through the caller", async () => {
		const source = "## Usage\n\nCall `run()` — see [Button](/showcase/button).\n\n- one\n- two\n\n```showcase-api\n\n```";
		await render(<ShowcaseMarkdown source={source} fences={API_FENCES} />);
		expect(screen.getByRole("header", { name: "Usage" })).toBeOnTheScreen();
		expect(screen.getByRole("link", { name: "Button" })).toBeOnTheScreen();
		expect(screen.getByText("API here")).toBeOnTheScreen();
		expect(screen.getByText("one")).toBeOnTheScreen();
	});
});

describe("the docs' fences", () => {
	it("draw nothing for an example the docs do not have", async () => {
		await render(<ShowcaseMarkdown source={`Before\n\n\`\`\`${EXAMPLE_FENCE}\nmissing-example\n\`\`\`\n\nAfter`} fences={docsFencesOf("button", [], [])} testID="docs" />);

		expect(screen.getByText("Before")).toBeOnTheScreen();
		expect(screen.getByText("After")).toBeOnTheScreen();
		expect(screen.queryByText("missing-example")).toBeNull();
		expect(screen.queryAllByRole("link")).toHaveLength(0);
	});
});

describe("ShowcaseMarkdown's every kind", () => {
	it("draws each block and inline, and opens a showcase link in the app, a web link in the browser and nothing else", async () => {
		const openUrl = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
		await render(<ShowcaseMarkdown source={EVERY_KIND} testID="markdown" />);
		expect(screen.getByRole("header", { name: "Title" })).toBeOnTheScreen();
		expect(screen.getByRole("header", { name: "Small heading" })).toBeOnTheScreen();
		// A heading keeps its picture inline, as its text; a level past the styled ones is drawn as body text.
		expect(screen.getByRole("header", { name: "Smallest heading with an icon" })).toHaveProp("className", expect.stringContaining("text-body font-sans"));
		expect(screen.getByText("3.")).toBeOnTheScreen();
		expect(screen.getByText("4.")).toBeOnTheScreen();
		expect(screen.getByText("Quoted")).toBeOnTheScreen();
		expect(screen.getByText("Wide picture")).toBeOnTheScreen();
		expect(screen.getByText("size")).toBeOnTheScreen();
		expect(screen.getByText("plain")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("link", { name: "Button" }));
		expect(mockPush).toHaveBeenCalledTimes(1);
		await fireEvent.press(screen.getByRole("link", { name: "MDN" }));
		expect(openUrl).toHaveBeenCalledWith("https://developer.mozilla.org");
		await fireEvent.press(screen.getByRole("link", { name: "mail" }));
		expect(openUrl).toHaveBeenCalledTimes(1);
		expect(mockPush).toHaveBeenCalledTimes(1);
	});

	it("leaves a web link that no browser opens as it is", async () => {
		jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("no browser"));
		await render(<ShowcaseMarkdown source="[MDN](https://developer.mozilla.org)" />);
		await fireEvent.press(screen.getByRole("link", { name: "MDN" }));
		expect(screen.getByRole("link", { name: "MDN" })).toBeOnTheScreen();
	});
});

describe("useLoaded", () => {
	it("is loading until the load settles, then ready; a failure can be retried", async () => {
		let attempts = 0;
		const load = (): Promise<string> => {
			attempts += 1;
			return attempts === 1 ? Promise.reject(new Error("offline")) : Promise.resolve("done");
		};
		const { result } = await renderHook(() => useLoaded(load));
		await waitFor((): void => {
			expect(result.current.state.status).toBe("failed");
		});
		await act((): void => {
			result.current.retry();
		});
		await waitFor((): void => {
			expect(result.current.state).toStrictEqual({ status: "ready", value: "done" });
		});
	});

	it("drops a load that settles after it is gone, whether it worked or failed", async () => {
		const settlers: { resolve: (value: string) => void; reject: (error: Error) => void }[] = [];
		const load = (): Promise<string> =>
			new Promise((resolve: (value: string) => void, reject: (error: Error) => void): void => {
				settlers.push({ resolve, reject });
			});
		const first = await renderHook(() => useLoaded(load));
		const second = await renderHook(() => useLoaded(load));
		expect(first.result.current.state.status).toBe("loading");
		await first.unmount();
		await second.unmount();
		const [worked, failed] = settlers;
		await act(async (): Promise<void> => {
			worked?.resolve("late");
			failed?.reject(new Error("late"));
			await Promise.resolve();
		});
		expect(first.result.current.state.status).toBe("loading");
		expect(second.result.current.state.status).toBe("loading");
	});
});
