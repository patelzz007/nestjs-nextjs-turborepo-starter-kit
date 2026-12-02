// @vitest-environment jsdom
import { useQueryClient } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { QueryProvider } from "../query-provider";

describe("QueryProvider", () => {
	it("gives the app one query client: a minute's staleness, one retry, no refetch on focus", () => {
		const { result, rerender } = renderHook(() => useQueryClient(), { wrapper: QueryProvider });
		const first = result.current;

		rerender();

		expect(result.current).toBe(first);
		expect(first.getDefaultOptions().queries).toMatchObject({ staleTime: 60_000, retry: 1, refetchOnWindowFocus: false });
	});
});
