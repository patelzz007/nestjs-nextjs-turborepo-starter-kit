// ============================================
// run.ts — the agent's loop: report, wait as long as the API asks, report again, until stopped
// ============================================
// `main.ts` runs it on this machine; a test runs it on a fake machine, transport and clock.

import { JsonValueSchema, type JsonValue } from "@workspace/shared";

import { AGENT_VERSION, type AgentLog, type ReportTransport, ServerAgent } from "./agent";
import type { AgentEnv } from "./env";
import type { Machine } from "./machine";

/** Schedules `run` after `delayMs`; returns what cancels it. */
export type Schedule = (run: () => void, delayMs: number) => () => void;

export interface AgentRunDependencies {
	readonly env: AgentEnv;
	readonly machine: Machine;
	readonly send: ReportTransport;
	readonly log: AgentLog;
	readonly now: () => number;
	readonly schedule: Schedule;
	/** Called once with the function that stops the loop (the process's SIGINT / SIGTERM). */
	readonly onStopSignal: (stop: () => void) => void;
}

/** A running agent: its first report's promise, and how to stop it. */
export interface RunningAgent {
	readonly started: Promise<void>;
	stop(): void;
}

/**
 * Sends a report with `fetch` and reads the API's JSON answer (validated as JSON, not trusted).
 *
 * **How to use:** `fetchTransport(fetch)`.
 * **Where to use:** `main.ts`, as the agent's `ReportTransport`; tests pass a fake `fetch`.
 * **Design:** Adapter — `fetch` behind the `ReportTransport` port (DIP).
 */
export function fetchTransport(fetchImpl: typeof fetch): ReportTransport {
	return async (url, init): Promise<{ readonly status: number; json(): Promise<JsonValue> }> => {
		const response = await fetchImpl(url, init);
		return { status: response.status, json: async (): Promise<JsonValue> => JsonValueSchema.parse(await response.json()) };
	};
}

/** The console as the agent's log. */
export const CONSOLE_LOG: AgentLog = {
	info: (message: string): void => {
		console.log(message);
	},
	warn: (message: string): void => {
		console.warn(message);
	},
};

/**
 * Starts reporting: one tick now, then one each time the agent's delay has passed, until `stop` (or the process's
 * stop signal). `stop` is idempotent and cancels the scheduled tick.
 *
 * **How to use:** `const running = runAgent(deps); await running.started;` … `running.stop()`.
 * **Where to use:** `main.ts`; tests pass a fake machine, transport, clock and scheduler.
 * **Design:** SRP — scheduling only (the agent does the work); DIP — every effect (timer, signal, log) is injected.
 */
export function runAgent(deps: AgentRunDependencies): RunningAgent {
	const agent = new ServerAgent({ machine: deps.machine, send: deps.send, apiUrl: deps.env.apiUrl, token: deps.env.token, log: deps.log, now: deps.now });
	let cancel: (() => void) | null = null;
	let stopped = false;
	// Read through a function: `stop` may run while a tick is awaited, which TypeScript's narrowing cannot see.
	const isStopped = (): boolean => stopped;

	const loop = async (): Promise<void> => {
		if (isStopped()) {
			return;
		}
		await agent.tick();
		if (isStopped()) {
			return;
		}
		cancel = deps.schedule((): void => {
			void loop();
		}, agent.delayMs);
	};

	const stop = (): void => {
		if (stopped) {
			return;
		}
		stopped = true;
		cancel?.();
		deps.log.info("Server agent stopped.");
	};

	deps.onStopSignal(stop);
	deps.log.info(`Server agent ${AGENT_VERSION} reporting to ${deps.env.apiUrl}`);
	return { started: loop(), stop };
}
