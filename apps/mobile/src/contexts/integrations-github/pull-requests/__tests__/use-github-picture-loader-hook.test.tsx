import { act, render, waitFor } from "@testing-library/react-native";
import type { GithubBodyImage } from "@workspace/shared";
import * as React from "react";

import { stubApi } from "../../../../../test/api-stub";
import { AppProviders, createTestRuntime } from "../../../../../test/app-harness";
import type { MarkdownImageLoader } from "../../../../components/markdown";
import { ApiImageAuthorizationProvider } from "../../../../lib/api-image-authorization";
import { useGithubPictureLoader } from "../use-github-picture-loader";

const PROXIED = "https://camo.githubusercontent.com/x";
const IMAGES: readonly GithubBodyImage[] = [{ source: "https://example.com/b.png", url: PROXIED }];

/** The loader the screen saw last (reset before each test). */
let lastLoader: MarkdownImageLoader | null = null;

function recordLoader(loader: MarkdownImageLoader): void {
	lastLoader = loader;
}

function Probe({ onLoader }: { readonly onLoader: (loader: MarkdownImageLoader) => void }): null {
	onLoader(useGithubPictureLoader(IMAGES));
	return null;
}

function loaderSeen(): MarkdownImageLoader {
	if (lastLoader === null) {
		throw new Error("The probe has not rendered");
	}
	return lastLoader;
}

beforeEach((): void => {
	lastLoader = null;
});

describe("useGithubPictureLoader", () => {
	it("loads a picture GitHub proxies from its own address, and renews nothing when that one fails", async () => {
		const api = stubApi({});
		await render(
			<AppProviders runtime={createTestRuntime()}>
				<ApiImageAuthorizationProvider>
					<Probe onLoader={recordLoader} />
				</ApiImageAuthorizationProvider>
			</AppProviders>,
		);

		await waitFor(() => {
			expect(loaderSeen().sourceFor("https://example.com/b.png")).toEqual({ uri: PROXIED });
		});
		await act((): void => {
			loaderSeen().onFailed?.({ uri: PROXIED });
		});
		expect(api.calls).toHaveLength(0);
	});
});
