import * as ServerApi from "../../lib/api/server-api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NotFoundSignal, pageExit, RedirectSignal, withNavigationSignals } from "../navigation";
import { ClassifiedQueryError, failedQuery, httpFailure, withTestFailureClassifier } from "../server-query";

// `server-only` throws outside React Server Components; stub it for tests.
vi.mock("server-only", () => ({}));

afterEach((): void => {
	vi.restoreAllMocks();
});

describe("server query doubles", () => {
	it("fail a query with the failure the test classifier then reports", async () => {
		const failure = httpFailure(403);
		const classifier = withTestFailureClassifier(ServerApi);

		await expect(failedQuery<string>(failure)).rejects.toThrow(new ClassifiedQueryError(failure));
		expect(classifier.classifyError(new ClassifiedQueryError(failure))).toEqual({ kind: "http", status: 403 });
	});

	it("leave any other error to the real classifier", () => {
		const real = vi.spyOn(ServerApi, "classifyError");
		const classifier = withTestFailureClassifier(ServerApi);
		const other = new Error("socket hang up");

		classifier.classifyError(other);

		expect(real).toHaveBeenCalledWith(other);
	});
});

describe("navigation signals", async () => {
	// Loaded as a whole module: the doubles replace two of its exits and keep the rest.
	const actual = await vi.importActual<typeof import("next/navigation")>("next/navigation");
	const navigation = withNavigationSignals(actual);

	it("keeps the rest of next/navigation real", () => {
		expect(navigation.usePathname).toBe(actual.usePathname);
	});

	it("turn redirect and notFound into signals a test can tell apart", async () => {
		await expect(
			pageExit(async (): Promise<void> => {
				await Promise.resolve();
				navigation.redirect("/auth/login");
			}),
		).resolves.toEqual({ kind: "redirect", url: "/auth/login" });
		await expect(
			pageExit(async (): Promise<void> => {
				await Promise.resolve();
				navigation.notFound();
			}),
		).resolves.toEqual({ kind: "not-found" });
		await expect(pageExit((): Promise<void> => Promise.resolve())).resolves.toEqual({ kind: "rendered" });
	});

	it("let every other failure through", async () => {
		await expect(pageExit((): Promise<void> => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
		expect(new RedirectSignal("/x").name).toBe("RedirectSignal");
		expect(new NotFoundSignal().message).toBe("notFound");
	});
});
