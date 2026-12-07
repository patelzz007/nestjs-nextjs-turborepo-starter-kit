// ============================================
// machine.ts — reading this machine (Linux and macOS alike)
// ============================================
// Design patterns:
//   - ADAPTER: `SystemInformationMachine` turns `systeminformation` (and `node:os`, `node:fs`) into
//     the shared `OpsServerLive` / `OpsHostFacts` shapes; the rest of the agent sees only `Machine`.
//   - Honest gaps: a figure a platform does not report (CPU steal and iowait outside Linux, open
//     files on macOS) is `null`, never a made-up zero.

import { readFile, statfs } from "node:fs/promises";
import { loadavg } from "node:os";

import { epochMs, OPS_MAX_DISKS, OPS_TOP_PROCESS_COUNT, type OpsHostFacts, type OpsServerLive } from "@workspace/shared";
import si from "systeminformation";

/** What the agent needs to know about the machine (a fake in the tests). */
export interface Machine {
	facts(): Promise<OpsHostFacts>;
	sample(): Promise<OpsServerLive>;
}

const KIB = 1_024;
const HUNDRED = 100;
const LINUX = "linux";
/** Pseudo and container file systems that are not "the disk". */
const IGNORED_FS: ReadonlySet<string> = new Set(["tmpfs", "devtmpfs", "overlay", "squashfs", "devfs", "autofs", "proc", "sysfs"]);
/** The longest process name reported (the API's contract caps it too). */
const MAX_PROCESS_NAME_LENGTH = 120;

/**
 * `value` as a percent in 0–100 (a non-finite reading counts as 0).
 *
 * **Design:** pure helper (SRP); a platform glitch can never send an impossible percent.
 */
function clampPercent(value: number): number {
	return Math.min(HUNDRED, Math.max(0, Number.isFinite(value) ? value : 0));
}

/**
 * `value`, or 0 when it is missing, non-finite or negative.
 *
 * **Design:** pure helper (SRP) normalising the library's optional readings.
 */
function nonNegative(value: number | null | undefined): number {
	return value === null || value === undefined || !Number.isFinite(value) ? 0 : Math.max(0, value);
}

/**
 * Percent of inodes in use on a mount (`statfs`), or `null` when the file system does not count them or cannot be
 * read.
 *
 * **Design:** honest gaps — an unknown figure is `null`, never a made-up zero.
 */
async function inodesPercent(readings: Pick<MachineReadings, "statfs">, mount: string): Promise<number | null> {
	try {
		const stats = await readings.statfs(mount);
		return stats.files > 0 ? clampPercent(((stats.files - stats.ffree) / stats.files) * HUNDRED) : null;
	} catch {
		return null;
	}
}

/**
 * Linux iowait between two `/proc/stat` readings, in percent.
 *
 * **How to use:** `const meter = new IowaitMeter(); await meter.percent();` each sample (the first answers `null`:
 * a rate needs two readings).
 * **Where to use:** `SystemInformationMachine` on Linux.
 * **Design:** encapsulation — the previous reading is private state; the `/proc/stat` reader is injectable (DIP), so
 * tests feed it text.
 */
export class IowaitMeter {
	private _previous: { readonly iowait: number; readonly total: number } | null = null;

	/**
	 * @param _readStat reads `/proc/stat` (the real file by default).
	 *
	 * **How to use:** `new IowaitMeter()`, or `new IowaitMeter(async () => fixture)` in a test.
	 * **Where to use:** see the class.
	 * **Design:** constructor injection with a production default.
	 */
	public constructor(private readonly _readStat: () => Promise<string> = (): Promise<string> => readFile("/proc/stat", "utf8")) {}

	/**
	 * The iowait percent since the previous call, or `null` (first call, unreadable or malformed `/proc/stat`, or a
	 * counter that did not advance).
	 *
	 * **How to use:** `await meter.percent()`.
	 * **Where to use:** once per sample.
	 * **Design:** a failed read is an unknown figure, not a failed sample (honest gaps).
	 */
	public async percent(): Promise<number | null> {
		// An unreadable /proc/stat (a container without /proc, a hardened host) is an unknown figure, not a failed
		// sample: before 2026-11-22 the read's rejection failed the whole report, and the agent sent nothing.
		const stat: string | null = await this._readStat().catch((): null => null);
		if (stat === null) {
			return null;
		}
		const line: string | undefined = stat.split("\n").find((entry) => entry.startsWith("cpu "));
		const fields: number[] = (line ?? "").trim().split(/\s+/).slice(1).map(Number);
		const iowaitIndex = 4;
		const iowait: number | undefined = fields.at(iowaitIndex);
		if (iowait === undefined || fields.some((value) => !Number.isFinite(value))) {
			return null;
		}
		const total: number = fields.reduce((sum, value) => sum + value, 0);
		const before = this._previous;
		this._previous = { iowait, total };
		if (before === null || total <= before.total) {
			return null;
		}
		return clampPercent(((iowait - before.iowait) / (total - before.total)) * HUNDRED);
	}
}

/**
 * The machine readings the adapter uses: the parts of `systeminformation`, `node:os` and `node:fs` it reads, each
 * narrowed to the fields it takes. The real libraries are one (`SYSTEM_READINGS`); a test passes a fake machine.
 */
export interface MachineReadings {
	osInfo(): Promise<{ readonly hostname: string; readonly distro: string; readonly release: string; readonly platform: string; readonly kernel: string }>;
	cpu(): Promise<{ readonly manufacturer: string; readonly brand: string; readonly cores: number }>;
	mem(): Promise<{ readonly total: number; readonly active: number; readonly swapused: number; readonly swaptotal: number }>;
	time(): { readonly uptime: number };
	currentLoad(): Promise<{ readonly currentLoad: number; readonly currentLoadSteal: number; readonly cpus: readonly { readonly load: number }[] }>;
	fsSize(): Promise<readonly { readonly type: string; readonly size: number; readonly used: number; readonly mount: string }[]>;
	/** Bytes read and written per second, across the file systems. */
	fsStats(): Promise<{ readonly readPerSec: number | null; readonly writePerSec: number | null }>;
	/** Read and write operations per second; null where the platform does not count them. */
	disksIO(): Promise<{ readonly readsPerSec: number | null; readonly writesPerSec: number | null }>;
	/** Bytes received and sent per second, per network interface. */
	networkStats(): Promise<readonly { readonly receivedPerSec: number; readonly sentPerSec: number }[]>;
	processes(): Promise<{ readonly all: number; readonly list: readonly { readonly pid: number; readonly name: string; readonly cpu: number; readonly memRss: number }[] }>;
	networkConnections(): Promise<readonly { readonly protocol: string; readonly state: string }[]>;
	fsOpenFiles(): Promise<{ readonly allocated: number | null }>;
	loadavg(): readonly number[];
	statfs(mount: string): Promise<{ readonly files: number; readonly ffree: number }>;
	readonly platform: string;
	now(): number;
}

/** This machine, read through `systeminformation`, `node:os` and `node:fs`. */
export const SYSTEM_READINGS: MachineReadings = {
	osInfo: () => si.osInfo(),
	cpu: () => si.cpu(),
	mem: () => si.mem(),
	time: () => si.time(),
	currentLoad: () => si.currentLoad(),
	fsSize: () => si.fsSize(),
	// systeminformation's own field names (`rx_sec`, `rIO_sec`) end here; the agent reads camelCase.
	fsStats: async () => {
		const stats = await si.fsStats();
		return { readPerSec: stats.rx_sec, writePerSec: stats.wx_sec };
	},
	disksIO: async () => {
		const io = await si.disksIO();
		return { readsPerSec: io.rIO_sec, writesPerSec: io.wIO_sec };
	},
	networkStats: async () => (await si.networkStats()).map((nic) => ({ receivedPerSec: nic.rx_sec, sentPerSec: nic.tx_sec })),
	processes: () => si.processes(),
	networkConnections: () => si.networkConnections(),
	fsOpenFiles: () => si.fsOpenFiles(),
	loadavg: () => loadavg(),
	statfs: (mount: string) => statfs(mount),
	platform: process.platform,
	now: () => Date.now(),
};

/**
 * This machine, read for the agent: the host's facts and one live sample (CPU, memory, disks, I/O, network,
 * processes).
 *
 * **How to use:** `new SystemInformationMachine()`; tests pass fake `MachineReadings`.
 * **Where to use:** `main.ts`, as the agent's `Machine`.
 * **Design:** Adapter — `systeminformation`, `node:os` and `node:fs` behind the `Machine` port (DIP); honest gaps
 * (`null` where a platform does not report a figure).
 */
export class SystemInformationMachine implements Machine {
	private readonly _iowait: IowaitMeter;
	private readonly _readings: MachineReadings;

	/**
	 * @param readings the machine's readings (the real libraries by default)
	 * @param iowait the iowait meter (a fresh one by default)
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** constructor injection with production defaults.
	 */
	public constructor(readings: MachineReadings = SYSTEM_READINGS, iowait: IowaitMeter = new IowaitMeter()) {
		this._readings = readings;
		this._iowait = iowait;
	}

	/**
	 * The host's facts: name, OS, kernel, CPU model and cores, memory, uptime ("unknown" where the platform is blank).
	 *
	 * **How to use:** `await machine.facts()`.
	 * **Where to use:** every report (the API keeps the host card current).
	 * **Design:** Adapter method — library shapes to the shared `OpsHostFacts` contract.
	 */
	public async facts(): Promise<OpsHostFacts> {
		const si = this._readings;
		const [os, cpu, memory] = await Promise.all([si.osInfo(), si.cpu(), si.mem()]);
		const time = si.time();
		return {
			hostname: os.hostname || "unknown",
			os: `${os.distro} ${os.release}`.trim() || os.platform,
			kernel: os.kernel || "unknown",
			cpuModel: `${cpu.manufacturer} ${cpu.brand}`.trim() || "unknown",
			cpuCores: Math.max(1, cpu.cores),
			memoryTotalBytes: Math.round(memory.total),
			uptimeSeconds: Math.round(nonNegative(time.uptime)),
		};
	}

	/**
	 * One live sample, every reading taken in parallel; pseudo file systems are left out and only the busiest
	 * processes are listed.
	 *
	 * **How to use:** `await machine.sample()`.
	 * **Where to use:** each agent tick.
	 * **Design:** Adapter method — library shapes to the shared `OpsServerLive` contract; Linux-only figures are
	 * `null` elsewhere.
	 */
	public async sample(): Promise<OpsServerLive> {
		const si = this._readings;
		const linux: boolean = si.platform === LINUX;
		const [load, memory, disks, fsStats, diskIo, network, processes, connections, openFiles] = await Promise.all([
			si.currentLoad(),
			si.mem(),
			si.fsSize(),
			si.fsStats(),
			si.disksIO(),
			si.networkStats(),
			si.processes(),
			si.networkConnections(),
			linux ? si.fsOpenFiles() : Promise.resolve(null),
		]);
		const [load1 = 0, load5 = 0, load15 = 0] = si.loadavg();
		const realDisks = disks.filter((disk) => !IGNORED_FS.has(disk.type) && disk.size > 0).slice(0, OPS_MAX_DISKS);
		return {
			sampledAt: epochMs(si.now()),
			cpuPercent: clampPercent(load.currentLoad),
			perCorePercent: load.cpus.map((core) => clampPercent(core.load)),
			stealPercent: linux ? clampPercent(load.currentLoadSteal) : null,
			iowaitPercent: linux ? await this._iowait.percent() : null,
			load1: nonNegative(load1),
			load5: nonNegative(load5),
			load15: nonNegative(load15),
			memoryUsedBytes: Math.round(nonNegative(memory.active)),
			memoryTotalBytes: Math.round(nonNegative(memory.total)),
			swapUsedBytes: Math.round(nonNegative(memory.swapused)),
			swapTotalBytes: Math.round(nonNegative(memory.swaptotal)),
			disks: await Promise.all(
				realDisks.map(async (disk) => ({
					mount: disk.mount,
					usedBytes: Math.round(nonNegative(disk.used)),
					totalBytes: Math.round(nonNegative(disk.size)),
					inodesPercent: await inodesPercent(si, disk.mount),
				})),
			),
			diskReadBytesPerSec: nonNegative(fsStats.readPerSec),
			diskWriteBytesPerSec: nonNegative(fsStats.writePerSec),
			diskReadIops: diskIo.readsPerSec === null ? null : nonNegative(diskIo.readsPerSec),
			diskWriteIops: diskIo.writesPerSec === null ? null : nonNegative(diskIo.writesPerSec),
			netRxBytesPerSec: network.reduce((sum, nic) => sum + nonNegative(nic.receivedPerSec), 0),
			netTxBytesPerSec: network.reduce((sum, nic) => sum + nonNegative(nic.sentPerSec), 0),
			tcpConnections: connections.filter((connection) => connection.protocol.startsWith("tcp") && connection.state === "ESTABLISHED").length,
			openFiles: openFiles === null ? null : Math.round(nonNegative(openFiles.allocated)),
			processCount: processes.all,
			topProcesses: [...processes.list]
				.sort((left, right) => right.cpu - left.cpu)
				.slice(0, OPS_TOP_PROCESS_COUNT)
				.map((process) => ({
					pid: process.pid,
					name: process.name.slice(0, MAX_PROCESS_NAME_LENGTH) || "unknown",
					cpuPercent: nonNegative(process.cpu),
					memoryBytes: Math.round(nonNegative(process.memRss) * KIB),
				})),
		};
	}
}
