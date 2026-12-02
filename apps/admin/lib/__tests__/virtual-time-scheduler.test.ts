import { interval, take, timer } from "rxjs";
import { describe, expect, it } from "vitest";

import { TEST_MAX_FRAME, VirtualTimeScheduler } from "../virtual-time-scheduler";

describe("VirtualTimeScheduler", () => {
	it("tells the virtual time, which moves only when advanced", () => {
		const scheduler = new VirtualTimeScheduler();
		expect(scheduler.now()).toBe(0);

		scheduler.advanceBy(250);

		expect(scheduler.now()).toBe(250);
	});

	it("fires what is due in order, and nothing that is not due yet", () => {
		const scheduler = new VirtualTimeScheduler();
		const seen: string[] = [];
		timer(300, scheduler).subscribe((): void => {
			seen.push("late");
		});
		timer(100, scheduler).subscribe((): void => {
			seen.push("early");
		});

		scheduler.advanceTo(200);
		expect(seen).toEqual(["early"]);
		expect(scheduler.pendingCount).toBe(1);

		scheduler.advanceTo(300);
		expect(seen).toEqual(["early", "late"]);
	});

	it("repeats an interval, and stops it when unsubscribed", () => {
		const scheduler = new VirtualTimeScheduler();
		const ticks: number[] = [];
		const subscription = interval(10, scheduler).subscribe((tick: number): void => {
			ticks.push(tick);
		});

		scheduler.advanceBy(30);
		subscription.unsubscribe();
		scheduler.advanceBy(30);

		expect(ticks).toEqual([0, 1, 2]);
		expect(scheduler.pendingCount).toBe(0);
	});

	it("flushes a finite stream to its end", () => {
		const scheduler = new VirtualTimeScheduler();
		const ticks: number[] = [];
		interval(10, scheduler)
			.pipe(take(3))
			.subscribe((tick: number): void => {
				ticks.push(tick);
			});

		scheduler.flush();

		expect(ticks).toEqual([0, 1, 2]);
	});

	it("refuses to flush a stream that never ends: a leak check", () => {
		const scheduler = new VirtualTimeScheduler();
		interval(10, scheduler).subscribe();

		expect((): void => {
			scheduler.flush();
		}).toThrow(`action(s) pending past frame ${String(TEST_MAX_FRAME + 10)}`);
	});
});
