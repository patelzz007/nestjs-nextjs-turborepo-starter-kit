import { afterEach, describe, expect, it, vi } from "vitest";

import { SystemInformationMachine } from "../machine";
import type { AgentRunDependencies, RunningAgent } from "../run";

/** What main.ts handed to runAgent (the loop itself is run.spec.ts's). */
const started: AgentRunDependencies[] = [];

vi.mock("../run", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../run")>();
	return {
		...actual,
		runAgent: (deps: AgentRunDependencies): RunningAgent => {
			started.push(deps);
			return { started: Promise.resolve(), stop: (): void => undefined };
		},
	};
});

afterEach((): void => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

describe("main", () => {
	it("starts the agent on this machine with the configured API, a real timer and the process's stop signals", async () => {
		vi.stubEnv("OPS_API_URL", "https://api.test");
		vi.stubEnv("OPS_AGENT_TOKEN", "a".repeat(40));
		const signals = vi.spyOn(process, "once");

		await import("../main");

		const deps = started.at(0);
		expect(deps?.env.apiUrl).toBe("https://api.test");
		expect(deps?.machine).toBeInstanceOf(SystemInformationMachine);
		expect(Math.abs((deps?.now() ?? 0) - Date.now())).toBeLessThan(1_000);

		const stop = vi.fn();
		deps?.onStopSignal(stop);
		expect(signals.mock.calls.map((call) => call.at(0))).toEqual(["SIGINT", "SIGTERM"]);
		signals.mockRestore();

		vi.useFakeTimers();
		const run = vi.fn();
		const cancel = deps?.schedule(run, 1_000);
		vi.advanceTimersByTime(999);
		expect(run).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(run).toHaveBeenCalledTimes(1);

		const cancelled = vi.fn();
		const cancelNext = deps?.schedule(cancelled, 1_000);
		cancelNext?.();
		vi.advanceTimersByTime(5_000);
		expect(cancelled).not.toHaveBeenCalled();
		expect(cancel).toBeTypeOf("function");
	});
});
