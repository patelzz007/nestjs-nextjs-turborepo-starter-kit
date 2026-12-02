// @vitest-environment jsdom
// The routes under /components/<slug>: the component's page, one group of its examples, and its docs. Each names
// the tab after the component (and the group), hands its page what the catalog and the generated content hold, and
// answers 404 for a slug, a group or docs that do not exist. The pages themselves are probes: they have their own suites.
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SHOWCASE_FEATURE_PARTS } from "@/components/component-showcase/generated/feature-index";
import type { ShowcaseComponentPageProps } from "@/components/component-showcase/showcase-component-page";
import type { ShowcaseDocsPageProps } from "@/components/component-showcase/showcase-docs-page";

const NOT_FOUND = "NEXT_NOT_FOUND";

vi.mock("next/navigation", () => ({
	notFound: (): void => {
		throw new Error(NOT_FOUND);
	},
}));

vi.mock("@/components/component-showcase/showcase-component-page", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/components/component-showcase/showcase-component-page")>()),
	ShowcaseComponentPage: ({ item, overview, part }: ShowcaseComponentPageProps): React.JSX.Element => (
		<article aria-label={item.entry.name}>
			<p>{overview === null ? "no overview" : "overview"}</p>
			<p>{part === null ? "every group" : part.label}</p>
		</article>
	),
}));

vi.mock("@/components/component-showcase/showcase-docs-page", () => ({
	ShowcaseDocsPage: ({ item, apiEntries }: ShowcaseDocsPageProps): React.JSX.Element => (
		<article aria-label={`${item.entry.name} docs`}>{apiEntries.length > 0 ? "api" : "no api"}</article>
	),
}));

// The real generated content, with a spy so a test can answer "no content written yet" for one call.
vi.mock("@/components/component-showcase/showcase-docs-data", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/components/component-showcase/showcase-docs-data")>();
	return { ...actual, loadShowcaseContent: vi.fn(actual.loadShowcaseContent) };
});

const { loadShowcaseContent } = await import("@/components/component-showcase/showcase-docs-data");
const { default: ComponentRoute, generateMetadata: componentMetadata } = await import("../[slug]/page");
const { default: ComponentPartRoute, generateMetadata: partMetadata } = await import("../[slug]/[part]/page");
const { default: ComponentDocsRoute, generateMetadata: docsMetadata } = await import("../[slug]/docs/page");

/** A component whose examples are split into groups, and its first group. */
function groupedComponent(): { readonly slug: string; readonly partId: string; readonly label: string } {
	for (const [slug, parts] of SHOWCASE_FEATURE_PARTS) {
		const [part] = parts;
		if (part !== undefined) {
			return { slug, partId: part.id, label: part.label };
		}
	}
	throw new Error("no showcase component has groups");
}

function params<Params>(value: Params): Promise<Params> {
	return Promise.resolve(value);
}

afterEach((): void => {
	cleanup();
});

describe("/components/<slug>", () => {
	it("names the tab after the component, or plainly for a slug the catalog lacks", async () => {
		await expect(componentMetadata({ params: params({ slug: "button" }) })).resolves.toEqual({ title: "Button" });
		await expect(componentMetadata({ params: params({ slug: "no-such-component" }) })).resolves.toEqual({ title: "Component" });
	});

	it("shows every group of the component with its overview, and answers 404 for an unknown slug", async () => {
		render(await ComponentRoute({ params: params({ slug: "button" }) }));
		expect(screen.getByRole("article", { name: "Button" }).textContent).toBe("overviewevery group");

		await expect(ComponentRoute({ params: params({ slug: "no-such-component" }) })).rejects.toThrow(NOT_FOUND);
	});

	it("shows the component without an overview while its content is not written yet", async () => {
		vi.mocked(loadShowcaseContent).mockResolvedValueOnce(null);

		render(await ComponentRoute({ params: params({ slug: "button" }) }));

		expect(screen.getByRole("article", { name: "Button" }).textContent).toBe("no overviewevery group");
	});
});

describe("/components/<slug>/<part>", () => {
	it("names the tab after the component and the group, or the component alone for a group it lacks", async () => {
		const { slug, partId, label } = groupedComponent();
		const metadata = await partMetadata({ params: params({ slug, part: partId }) });
		expect(metadata.title).toContain(`: ${label}`);
		await expect(partMetadata({ params: params({ slug: "button", part: "no-such-group" }) })).resolves.toEqual({ title: "Button" });
		await expect(partMetadata({ params: params({ slug: "no-such-component", part: "no-such-group" }) })).resolves.toEqual({ title: "Component" });
	});

	it("shows the one group, and answers 404 for an unknown slug or group", async () => {
		const { slug, partId, label } = groupedComponent();
		render(await ComponentPartRoute({ params: params({ slug, part: partId }) }));
		expect(screen.getByRole("article").textContent).toContain(label);

		await expect(ComponentPartRoute({ params: params({ slug, part: "no-such-group" }) })).rejects.toThrow(NOT_FOUND);
		await expect(ComponentPartRoute({ params: params({ slug: "no-such-component", part: partId }) })).rejects.toThrow(NOT_FOUND);
	});

	it("shows the group without an overview while the component's content is not written yet", async () => {
		const { slug, partId } = groupedComponent();
		vi.mocked(loadShowcaseContent).mockResolvedValueOnce(null);

		render(await ComponentPartRoute({ params: params({ slug, part: partId }) }));

		expect(screen.getByRole("article").textContent).toContain("no overview");
	});
});

describe("/components/<slug>/docs", () => {
	it("names the tab after the component's docs", async () => {
		await expect(docsMetadata({ params: params({ slug: "button" }) })).resolves.toEqual({ title: "Button docs" });
		await expect(docsMetadata({ params: params({ slug: "no-such-component" }) })).resolves.toEqual({ title: "Component docs" });
	});

	it("shows the docs with the API reference, and answers 404 for an unknown slug", async () => {
		render(await ComponentDocsRoute({ params: params({ slug: "button" }) }));
		expect(screen.getByRole("article", { name: "Button docs" }).textContent).toBe("api");

		await expect(ComponentDocsRoute({ params: params({ slug: "no-such-component" }) })).rejects.toThrow(NOT_FOUND);
	});
});
