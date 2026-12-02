import { describe, expect, it } from "vitest";

import { AGENT_VERSION, type ReportTransport } from "../agent";
import { CONSOLE_LOG, fetchTransport, runAgent, type Schedule } from "../run";
import { FakeMachine, liveSample } from "./fixtures";

function fakeMachine(): FakeMachine {
	return new FakeMachine([liveSample()]);
}

const ENV = { apiUrl: "https://api.test", token: "agent-token" };

/** A schedule the test steps by hand: it remembers what is due and how long it waits. */
class ManualSchedule {
	public readonly delays: number[] = [];
	public cancelled = 0;
	private _due: (() => void) | null = null;
	private _last: (() => void) | null = null;

	public readonly schedule: Schedule = (run, delayMs) => {
		this.delays.push(delayMs);
		this._due = run;
		this._last = run;
		return (): void => {
			this.cancelled += 1;
			this._due = null;
		};
	};

	public fire(): void {
		const due = this._due;
		this._due = null;
		due?.();
	}

	/** Runs the last scheduled turn even if it was cancelled (a timer that fired as the cancel came). */
	public fireLateTimer(): void {
		this._last?.();
	}

	public get pending(): boolean {
		return this._due !== null;
	}
}

function okTransport(sent: string[], nextReportInMs = 5_000): ReportTransport {
	return (url) => {
		sent.push(url);
		return Promise.resolve({ status: 200, json: () => Promise.resolve({ success: true, data: { nextReportInMs }, meta: { correlationId: "test", timestamp: 0 } }) });
	};
}

/** Lets pending promise callbacks run. */
function flush(): Promise<void> {
	return new Promise((resolve) => {
		setImmediate(resolve);
	});
}

describe("runAgent", () => {
	it("announces itself, reports at once, then again each time the API's delay has passed", async () => {
		const schedule = new ManualSchedule();
		const sent: string[] = [];
		const messages: string[] = [];
		const running = runAgent({
			env: ENV,
			machine: fakeMachine(),
			send: okTransport(sent, 7_000),
			log: { info: (message) => messages.push(message), warn: (message) => messages.push(message) },
			now: () => 1_800_000_000_000,
			schedule: schedule.schedule,
			onStopSignal: () => undefined,
		});

		await running.started;
		expect(sent).toHaveLength(1);
		expect(schedule.delays).toEqual([7_000]);

		schedule.fire();
		await flush();

		expect(sent).toHaveLength(2);
		expect(messages.at(0)).toBe(`Server agent ${AGENT_VERSION} reporting to https://api.test`);
	});

	it("stops on the stop signal: the next report is cancelled and nothing more is sent", async () => {
		const schedule = new ManualSchedule();
		const sent: string[] = [];
		const signals: (() => void)[] = [];
		const messages: string[] = [];
		const running = runAgent({
			env: ENV,
			machine: fakeMachine(),
			send: okTransport(sent),
			log: { info: (message) => messages.push(message), warn: (message) => messages.push(message) },
			now: () => 0,
			schedule: schedule.schedule,
			onStopSignal: (stop) => {
				signals.push(stop);
			},
		});
		await running.started;

		// SIGINT, then SIGTERM: the second stop does nothing.
		signals.at(0)?.();
		signals.at(0)?.();

		expect(schedule.cancelled).toBe(1);
		expect(schedule.pending).toBe(false);
		expect(messages.filter((message) => message === "Server agent stopped.")).toHaveLength(1);
	});

	it("schedules nothing when stopped while a report is in flight", async () => {
		const schedule = new ManualSchedule();
		let release: () => void = () => undefined;
		const slow: ReportTransport = () =>
			new Promise((resolve) => {
				release = (): void => {
					resolve({ status: 200, json: () => Promise.resolve({ success: true, data: { nextReportInMs: 1_000 }, meta: { correlationId: "test", timestamp: 0 } }) });
				};
			});
		const running = runAgent({
			env: ENV,
			machine: fakeMachine(),
			send: slow,
			log: CONSOLE_LOG_SILENT,
			now: () => 0,
			schedule: schedule.schedule,
			onStopSignal: () => undefined,
		});
		await flush();

		running.stop();
		release();
		await running.started;

		expect(schedule.delays).toEqual([]);
	});

	it("does not report at all once stopped before its scheduled turn", async () => {
		const schedule = new ManualSchedule();
		const sent: string[] = [];
		const running = runAgent({
			env: ENV,
			machine: fakeMachine(),
			send: okTransport(sent),
			log: CONSOLE_LOG_SILENT,
			now: () => 0,
			schedule: schedule.schedule,
			onStopSignal: () => undefined,
		});
		await running.started;
		running.stop();

		// A timer that fires anyway (it was already queued when the cancel came) must not report.
		schedule.fireLateTimer();
		await flush();

		expect(sent).toHaveLength(1);
	});
});

const CONSOLE_LOG_SILENT = { info: (): void => undefined, warn: (): void => undefined };

describe("fetchTransport", () => {
	it("posts with fetch and reads the JSON answer", async () => {
		const calls: string[] = [];
		const fakeFetch: typeof fetch = (input) => {
			calls.push(new Request(input).url);
			return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 202 }));
		};

		const response = await fetchTransport(fakeFetch)("https://api.test/report", { method: "POST", headers: {}, body: "{}" });

		expect(calls).toEqual(["https://api.test/report"]);
		expect(response.status).toBe(202);
		expect(await response.json()).toEqual({ ok: true });
	});
});

describe("CONSOLE_LOG", () => {
	it("writes information to stdout and warnings to stderr", () => {
		const written: string[] = [];
		const info = console.log;
		const warn = console.warn;
		console.log = (message: string): void => {
			written.push(`log:${message}`);
		};
		console.warn = (message: string): void => {
			written.push(`warn:${message}`);
		};
		try {
			CONSOLE_LOG.info("up");
			CONSOLE_LOG.warn("slow");
		} finally {
			console.log = info;
			console.warn = warn;
		}

		expect(written).toEqual(["log:up", "warn:slow"]);
	});
});
