// @vitest-environment jsdom
// What a board change refreshes: both boards and each touched item's page once (an item without a parent touches none).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { epochMs, type Envelope, type KanbanTaskDetail } from "@workspace/shared";
import * as React from "react";
import { describe, expect, it, vi } from "vitest";

import { kanbanTaskDetail } from "@/testing/kanban-test-fixtures";

import { invalidateKanban } from "../kanban-cache";
import { useKanbanItemUpdate } from "../use-kanban-item-update";

describe("invalidateKanban", () => {
	it("refreshes both boards and each item page once, skipping a missing parent", async () => {
		const queryClient = new QueryClient();
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");

		await invalidateKanban(queryClient, ["task-1", null, "task-1"]);

		expect(invalidate).toHaveBeenCalledWith({ queryKey: apiRouter.kanban.task.scopeKey({ taskId: "task-1" }) });
		expect(invalidate).toHaveBeenCalledTimes(3);
	});
});

describe("useKanbanItemUpdate", () => {
	it("stores the item as answered, then refreshes its activity and both boards", async () => {
		const queryClient = new QueryClient();
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");
		const wrapper = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
		const detail = kanbanTaskDetail();
		const { result } = renderHook(() => useKanbanItemUpdate(detail.id), { wrapper });
		const response: Envelope<KanbanTaskDetail> = { success: true, data: detail, meta: { correlationId: "c-1", timestamp: epochMs(0) } };

		await result.current(response);

		expect(queryClient.getQueryData(apiRouter.kanban.task.queryKey({ taskId: detail.id }))).toEqual(response);
		expect(invalidate).toHaveBeenCalledWith({ queryKey: apiRouter.kanban.activity.scopeKey({ taskId: detail.id }) });
		expect(invalidate).toHaveBeenCalledTimes(3);
	});
});
