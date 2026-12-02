// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { epochMs, PERMISSION, type OpsFailedJobList, type OpsQueueList } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import { accessibilityViolations } from "@workspace/ui/testing/axe";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatFailureRate, QueuesView } from "@/contexts/operations/components/queues-view";

interface JobMutationOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

/** The retry and discard handlers, as the card last registered them. */
interface JobMutationProbes {
	retry: JobMutationOptions | undefined;
	discard: JobMutationOptions | undefined;
}

const { queuesQuery, failedQuery, retryMutate, discardMutate, permissions } = vi.hoisted(() => ({
	queuesQuery: vi.fn(),
	failedQuery: vi.fn(),
	retryMutate: vi.fn(),
	discardMutate: vi.fn(),
	permissions: { granted: new Set<string>() },
}));
const jobMutations = vi.hoisted((): JobMutationProbes => ({ retry: undefined, discard: undefined }));

vi.mock("@tanstack/react-query", async (importOriginal) => ({ ...(await importOriginal<object>()), useQueryClient: (): object => ({ invalidateQueries: vi.fn() }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			operations: {
				queues: { useQuery: queuesQuery },
				queueFailedJobs: { useQuery: failedQuery },
				retryQueueJob: {
					useMutation: (options: JobMutationOptions): object => {
						jobMutations.retry = options;
						return { mutate: retryMutate, isPending: false };
					},
				},
				discardQueueJob: {
					useMutation: (options: JobMutationOptions): object => {
						jobMutations.discard = options;
						return { mutate: discardMutate, isPending: false };
					},
				},
			},
		},
	}),
}));

/** The session's ability, built from whatever `permissions.granted` holds when the test renders. */
function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return (
		<UiKitTestProviders>
			<SessionAbilityProvider capabilities={[...permissions.granted]} namespace="platform">
				{children}
			</SessionAbilityProvider>
		</UiKitTestProviders>
	);
}

const LIST: OpsQueueList = {
	available: true,
	metricsWindowMinutes: 60,
	queues: [
		{ name: "email.send", waiting: 4, active: 1, delayed: 0, failed: 2, paused: false, completedLastHour: 18, failedLastHour: 2, failureRatePercent: 10 },
		{ name: "storage.scan", waiting: 0, active: 0, delayed: 0, failed: 0, paused: true, completedLastHour: 0, failedLastHour: 0, failureRatePercent: null },
	],
};
const FAILED: OpsFailedJobList = {
	queue: "email.send",
	total: 2,
	jobs: [
		{
			id: "job-7",
			name: "send",
			failedReason: "SMTP 554: mailbox unavailable",
			attemptsMade: 3,
			maxAttempts: 3,
			createdAt: epochMs(Date.UTC(2026, 10, 3, 9, 0)),
			failedAt: epochMs(Date.UTC(2026, 10, 3, 9, 5)),
		},
	],
};
const REASON = "The mail provider is back; send again";

beforeEach((): void => {
	queuesQuery.mockReturnValue({ data: { data: LIST } });
	failedQuery.mockReturnValue({ data: { data: FAILED } });
	permissions.granted = new Set<string>([PERMISSION.BACKGROUND_JOB.UPDATE, PERMISSION.BACKGROUND_JOB.DELETE]);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

function firstFailedJob(): OpsFailedJobList["jobs"][number] {
	const [job] = FAILED.jobs;
	if (job === undefined) {
		throw new Error("the fixture holds a failed job");
	}
	return job;
}

function openFailedJobs(): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: "Failed jobs in email.send" }));
	});
}

describe("formatFailureRate", () => {
	it("reads as a percentage, or a dash when nothing finished", () => {
		expect(formatFailureRate(12.5)).toBe("12.5%");
		expect(formatFailureRate(null)).toBe("—");
	});
});

describe("QueuesView", () => {
	it("shows every queue's depth, last hour and failure rate, and which are paused", () => {
		render(<QueuesView />, { wrapper: Providers });
		const table = within(screen.getByRole("table", { name: "Queues" }));
		expect(table.getByText("email.send")).toBeTruthy();
		expect(table.getByText("18 done, 2 failed")).toBeTruthy();
		expect(table.getByText("10%")).toBeTruthy();
		expect(table.getByText("Paused")).toBeTruthy();
		expect(table.getByRole("button", { name: "Failed jobs in storage.scan" })).toHaveProperty("disabled", true);
	});

	it("marks a failure rate below the danger line as a warning", () => {
		queuesQuery.mockReturnValue({
			data: {
				data: {
					...LIST,
					queues: [{ name: "email.send", waiting: 0, active: 0, delayed: 0, failed: 1, paused: false, completedLastHour: 24, failedLastHour: 1, failureRatePercent: 4 }],
				},
			},
		});
		render(<QueuesView />, { wrapper: Providers });

		const rate = within(screen.getByRole("table", { name: "Queues" })).getByText("4%");
		expect(rate.closest("[data-tone]")?.getAttribute("data-tone")).toBe("warning");
	});

	it("says so where the API runs without queues", () => {
		queuesQuery.mockReturnValue({ data: { data: { available: false, metricsWindowMinutes: 60, queues: [] } } });
		render(<QueuesView />, { wrapper: Providers });
		expect(screen.getByText("No queues here")).toBeTruthy();
	});

	it("lists a queue's failed jobs and retries or discards one only once a reason is given", () => {
		render(<QueuesView />, { wrapper: Providers });
		openFailedJobs();
		expect(failedQuery).toHaveBeenCalledWith({ queueName: "email.send" });
		expect(screen.getByText("SMTP 554: mailbox unavailable")).toBeTruthy();
		expect(screen.getByText("3 of 3")).toBeTruthy();

		const retry = screen.getByRole("button", { name: "Retry job job-7" });
		expect(retry).toHaveProperty("disabled", true);
		act((): void => {
			fireEvent.change(screen.getByLabelText("Why (kept in the audit log)"), { target: { value: REASON } });
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Retry job job-7" }));
		});
		expect(retryMutate).toHaveBeenCalledWith({ queueName: "email.send", jobId: "job-7", reason: REASON });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Discard job job-7" }));
		});
		expect(discardMutate).toHaveBeenCalledWith({ queueName: "email.send", jobId: "job-7", reason: REASON });
	});

	it("offers no retry, discard or reason to staff who may only look", () => {
		permissions.granted = new Set();
		render(<QueuesView />, { wrapper: Providers });
		openFailedJobs();
		expect(screen.getByText("SMTP 554: mailbox unavailable")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Retry job job-7" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Discard job job-7" })).toBeNull();
		expect(screen.queryByLabelText("Why (kept in the audit log)")).toBeNull();
	});

	it("waits on skeletons, then reads an empty queue, a capped list and a job with nothing recorded", () => {
		queuesQuery.mockReturnValue({ data: undefined });
		const { container, rerender } = render(<QueuesView />, { wrapper: Providers });
		expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();

		queuesQuery.mockReturnValue({ data: { data: LIST } });
		failedQuery.mockReturnValue({ data: undefined });
		rerender(<QueuesView />);
		openFailedJobs();
		expect(screen.getByText("Loading…")).toBeTruthy();

		failedQuery.mockReturnValue({ data: { data: { queue: "email.send", total: 0, jobs: [] } } });
		rerender(<QueuesView />);
		expect(screen.getByText("No failed jobs left in this queue.")).toBeTruthy();

		failedQuery.mockReturnValue({ data: { data: { queue: "email.send", total: 9, jobs: [{ ...firstFailedJob(), failedReason: null, failedAt: null }] } } });
		rerender(<QueuesView />);
		expect(screen.getByText("The newest 1 of 9.")).toBeTruthy();
		const failedTable = within(screen.getByRole("table", { name: "Failed jobs in email.send" }));
		expect(failedTable.getByText("No reason recorded")).toBeTruthy();
		expect(failedTable.getByText("—")).toBeTruthy();
	});

	it("says a retry or a discard worked, or why it did not", async () => {
		const success = vi.spyOn(toastMessage, "success");
		const failure = vi.spyOn(toastMessage, "error");
		render(<QueuesView />, { wrapper: Providers });
		openFailedJobs();

		await act(async (): Promise<void> => {
			await jobMutations.retry?.onSuccess();
			await jobMutations.discard?.onSuccess();
		});
		act((): void => {
			jobMutations.retry?.onError(new Error("gone"));
			jobMutations.discard?.onError(new Error("gone"));
		});

		expect(success.mock.calls.map(([toast]) => toast.title)).toEqual(["Job queued again", "Job discarded"]);
		expect(failure.mock.calls.map(([toast]) => toast.title)).toEqual(["Could not retry the job", "Could not discard the job"]);
	});

	it("has no serious accessibility problems (enhancement 3.2)", async () => {
		render(<QueuesView />, { wrapper: Providers });
		openFailedJobs();
		await expect(accessibilityViolations(document.body)).resolves.toStrictEqual([]);
	});
});
