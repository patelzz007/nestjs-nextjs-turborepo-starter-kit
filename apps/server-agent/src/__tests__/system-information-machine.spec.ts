import { OPS_MAX_DISKS, OPS_TOP_PROCESS_COUNT } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { IowaitMeter, type MachineReadings, SYSTEM_READINGS, SystemInformationMachine } from "../machine";

const GIB = 1_073_741_824;
const NOW = 1_800_000_000_000;

/** A Linux box with one real disk, one tmpfs, two NICs and three processes; override any reading. */
function readings(overrides: Partial<MachineReadings> = {}): MachineReadings {
	return {
		osInfo: () => Promise.resolve({ hostname: "web-01", distro: "Ubuntu", release: "24.04", platform: "linux", kernel: "6.8.0" }),
		cpu: () => Promise.resolve({ manufacturer: "AMD", brand: "EPYC 7B13", cores: 8 }),
		mem: () => Promise.resolve({ total: 16 * GIB, active: 6 * GIB, swapused: GIB, swaptotal: 2 * GIB }),
		time: () => ({ uptime: 3_600.4 }),
		currentLoad: () => Promise.resolve({ currentLoad: 42.5, currentLoadSteal: 1.5, cpus: [{ load: 40 }, { load: 45 }] }),
		fsSize: () =>
			Promise.resolve([
				{ type: "ext4", size: 100 * GIB, used: 60 * GIB, mount: "/" },
				{ type: "tmpfs", size: GIB, used: 0, mount: "/run" },
			]),
		fsStats: () => Promise.resolve({ readPerSec: 1_000, writePerSec: 2_000 }),
		disksIO: () => Promise.resolve({ readsPerSec: 10, writesPerSec: 20 }),
		networkStats: () =>
			Promise.resolve([
				{ receivedPerSec: 100, sentPerSec: 50 },
				{ receivedPerSec: 300, sentPerSec: 150 },
			]),
		processes: () =>
			Promise.resolve({
				all: 3,
				list: [
					{ pid: 1, name: "systemd", cpu: 0.1, memRss: 10_000 },
					{ pid: 2, name: "node", cpu: 30, memRss: 200_000 },
					{ pid: 3, name: "", cpu: 5, memRss: 1_000 },
				],
			}),
		networkConnections: () =>
			Promise.resolve([
				{ protocol: "tcp", state: "ESTABLISHED" },
				{ protocol: "tcp6", state: "ESTABLISHED" },
				{ protocol: "tcp", state: "LISTEN" },
				{ protocol: "udp", state: "ESTABLISHED" },
			]),
		fsOpenFiles: () => Promise.resolve({ allocated: 1_234 }),
		loadavg: () => [1.5, 1.2, 0.9],
		statfs: () => Promise.resolve({ files: 1_000, ffree: 750 }),
		platform: "linux",
		now: () => NOW,
		...overrides,
	};
}

/** An iowait meter that reads `percent` straight away (its own two-reading logic is in machine.spec.ts). */
function iowaitOf(percent: number): IowaitMeter {
	let readings = 0;
	return new IowaitMeter((): Promise<string> => {
		readings += 1;
		return Promise.resolve(readings === 1 ? "cpu  0 0 0 0 0\n" : `cpu  0 0 0 ${String(100 - percent)} ${String(percent)}\n`);
	});
}

describe("SystemInformationMachine.facts", () => {
	it("describes the host", async () => {
		expect(await new SystemInformationMachine(readings()).facts()).toEqual({
			hostname: "web-01",
			os: "Ubuntu 24.04",
			kernel: "6.8.0",
			cpuModel: "AMD EPYC 7B13",
			cpuCores: 8,
			memoryTotalBytes: 16 * GIB,
			uptimeSeconds: 3_600,
		});
	});

	it("says unknown rather than blank, falls back to the platform name, and never reports fewer than one core", async () => {
		const machine = new SystemInformationMachine(
			readings({
				osInfo: () => Promise.resolve({ hostname: "", distro: "", release: "", platform: "darwin", kernel: "" }),
				cpu: () => Promise.resolve({ manufacturer: "", brand: "", cores: 0 }),
				time: () => ({ uptime: Number.NaN }),
			}),
		);

		expect(await machine.facts()).toMatchObject({ hostname: "unknown", os: "darwin", kernel: "unknown", cpuModel: "unknown", cpuCores: 1, uptimeSeconds: 0 });
	});
});

describe("SystemInformationMachine.sample", () => {
	it("reads a Linux box: steal, iowait and open files included", async () => {
		const meter = iowaitOf(10);
		await meter.percent();
		const sample = await new SystemInformationMachine(readings(), meter).sample();

		expect(sample).toMatchObject({
			sampledAt: NOW,
			cpuPercent: 42.5,
			perCorePercent: [40, 45],
			stealPercent: 1.5,
			iowaitPercent: 10,
			load1: 1.5,
			load5: 1.2,
			load15: 0.9,
			memoryUsedBytes: 6 * GIB,
			memoryTotalBytes: 16 * GIB,
			swapUsedBytes: GIB,
			swapTotalBytes: 2 * GIB,
			diskReadBytesPerSec: 1_000,
			diskWriteBytesPerSec: 2_000,
			diskReadIops: 10,
			diskWriteIops: 20,
			netRxBytesPerSec: 400,
			netTxBytesPerSec: 200,
			tcpConnections: 2,
			openFiles: 1_234,
			processCount: 3,
		});
	});

	it("keeps only real disks, with their inode use", async () => {
		const sample = await new SystemInformationMachine(readings()).sample();

		expect(sample.disks).toEqual([{ mount: "/", usedBytes: 60 * GIB, totalBytes: 100 * GIB, inodesPercent: 25 }]);
	});

	it("drops pseudo file systems and empty volumes, and keeps at most the disk limit", async () => {
		const many = Array.from({ length: OPS_MAX_DISKS + 2 }, (_unused: undefined, index: number) => ({ type: "xfs", size: GIB, used: 0, mount: `/data${String(index)}` }));
		const machine = new SystemInformationMachine(
			readings({
				fsSize: () => Promise.resolve([{ type: "overlay", size: GIB, used: 0, mount: "/" }, { type: "ext4", size: 0, used: 0, mount: "/empty" }, ...many]),
			}),
		);

		const { disks } = await machine.sample();

		expect(disks).toHaveLength(OPS_MAX_DISKS);
		expect(disks.map((disk) => disk.mount)).not.toContain("/");
		expect(disks.map((disk) => disk.mount)).not.toContain("/empty");
	});

	it.each<[string, MachineReadings["statfs"]]>([
		["the file system does not count inodes", (): Promise<{ files: number; ffree: number }> => Promise.resolve({ files: 0, ffree: 0 })],
		["statfs fails", (): Promise<{ files: number; ffree: number }> => Promise.reject(new Error("EACCES"))],
	])("reports no inode figure when %s", async (_case, statfs) => {
		const { disks } = await new SystemInformationMachine(readings({ statfs })).sample();

		expect(disks.at(0)?.inodesPercent).toBeNull();
	});

	it("leaves out what macOS does not report: steal, iowait and open files", async () => {
		let openFilesAsked = false;
		const machine = new SystemInformationMachine(
			readings({
				platform: "darwin",
				fsOpenFiles: () => {
					openFilesAsked = true;
					return Promise.resolve({ allocated: 9 });
				},
			}),
		);

		const sample = await machine.sample();

		expect(sample).toMatchObject({ stealPercent: null, iowaitPercent: null, openFiles: null });
		expect(openFilesAsked).toBe(false);
	});

	it("keeps unknown disk IOPS unknown, and open files unknown when Linux cannot count them", async () => {
		const machine = new SystemInformationMachine(
			readings({ disksIO: () => Promise.resolve({ readsPerSec: null, writesPerSec: null }), fsOpenFiles: () => Promise.resolve({ allocated: null }) }),
		);

		expect(await machine.sample()).toMatchObject({ diskReadIops: null, diskWriteIops: null, openFiles: 0 });
	});

	it("never reports a negative, missing or impossible figure", async () => {
		const machine = new SystemInformationMachine(
			readings({
				currentLoad: () => Promise.resolve({ currentLoad: 140, currentLoadSteal: Number.NaN, cpus: [{ load: -5 }] }),
				mem: () => Promise.resolve({ total: 16 * GIB, active: -1, swapused: Number.POSITIVE_INFINITY, swaptotal: 0 }),
				fsStats: () => Promise.resolve({ readPerSec: null, writePerSec: -3 }),
				loadavg: () => [],
			}),
		);

		expect(await machine.sample()).toMatchObject({
			cpuPercent: 100,
			stealPercent: 0,
			perCorePercent: [0],
			memoryUsedBytes: 0,
			swapUsedBytes: 0,
			load1: 0,
			load5: 0,
			load15: 0,
			diskReadBytesPerSec: 0,
			diskWriteBytesPerSec: 0,
		});
	});

	it("lists the busiest processes first, at most the top count, named and sized", async () => {
		const list = Array.from({ length: OPS_TOP_PROCESS_COUNT + 3 }, (_unused: undefined, index: number) => ({ pid: index, name: "x".repeat(200), cpu: index, memRss: 2 }));
		const machine = new SystemInformationMachine(readings({ processes: () => Promise.resolve({ all: list.length, list }) }));

		const { topProcesses } = await machine.sample();

		expect(topProcesses).toHaveLength(OPS_TOP_PROCESS_COUNT);
		expect(topProcesses.at(0)).toEqual({ pid: list.length - 1, name: "x".repeat(120), cpuPercent: list.length - 1, memoryBytes: 2_048 });
	});

	it("names a nameless process unknown", async () => {
		const { topProcesses } = await new SystemInformationMachine(readings()).sample();

		expect(topProcesses.map((process) => process.name)).toEqual(["node", "unknown", "systemd"]);
	});
});

/** Reading every figure of a real machine (process list, open connections) takes a few seconds. */
const REAL_MACHINE_TIMEOUT_MS = 60_000;

describe("SYSTEM_READINGS", () => {
	it("reads this machine", async () => {
		expect(SYSTEM_READINGS.platform).toBe(process.platform);
		expect(Math.abs(SYSTEM_READINGS.now() - Date.now())).toBeLessThan(1_000);
		expect(SYSTEM_READINGS.loadavg()).toHaveLength(3);
		expect((await SYSTEM_READINGS.statfs("/")).files).toBeGreaterThanOrEqual(0);
		expect(SYSTEM_READINGS.time().uptime).toBeGreaterThan(0);
		expect(await SYSTEM_READINGS.fsOpenFiles()).toHaveProperty("allocated");
	});

	it(
		"gives the real machine's facts and a full sample through the adapter",
		async () => {
			const machine = new SystemInformationMachine();

			const facts = await machine.facts();
			const sample = await machine.sample();

			expect(facts.cpuCores).toBeGreaterThanOrEqual(1);
			expect(facts.memoryTotalBytes).toBeGreaterThan(0);
			expect(sample.memoryTotalBytes).toBeGreaterThan(0);
			expect(sample.processCount).toBeGreaterThan(0);
			expect(sample.cpuPercent).toBeGreaterThanOrEqual(0);
			expect(sample.cpuPercent).toBeLessThanOrEqual(100);
		},
		REAL_MACHINE_TIMEOUT_MS,
	);
});
