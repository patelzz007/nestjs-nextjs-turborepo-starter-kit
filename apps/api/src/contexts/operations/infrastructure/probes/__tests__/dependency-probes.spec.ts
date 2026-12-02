import { createServer as createHttpServer, type Server as HttpServer } from "node:http";
import { createServer as createTcpServer, type AddressInfo, type Server as TcpServer } from "node:net";
import type { PeerCertificate } from "node:tls";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import {
	EndpointsProbe,
	KafkaProbe,
	parseRedisInfo,
	PostgresProbe,
	PROBE_TIMEOUT_MS,
	QueuesProbe,
	RabbitMqProbe,
	RedisProbe,
	tcpReachable,
	tlsDaysLeft,
	type ProbeTlsSocket,
	type TcpConnect,
	type TlsConnect,
} from "../dependency-probes";

const NOW = Date.parse("2026-12-01T00:00:00.000Z");
const MS_PER_DAY = 86_400_000;
const CERTIFICATE_DAYS = 30;
const PERCENT = 100;
const SERVICE_UNAVAILABLE = 503;
const OK = 200;

type Listener = (error: Error) => void;

/** A socket the test drives: it fires the events the probe listens for, and records how it was closed. */
class ScriptedSocket implements ProbeTlsSocket {
	public readonly closes: string[] = [];
	public certificate = new Date(NOW + CERTIFICATE_DAYS * MS_PER_DAY).toUTCString();
	public onSecure: () => void = (): void => {};
	private readonly listeners = new Map<string, Listener>();

	public once(event: "connect" | "timeout" | "error", listener: Listener): void {
		this.listeners.set(event, listener);
	}

	public fire(event: "connect" | "timeout" | "error", error: Error = new Error(event)): void {
		this.listeners.get(event)?.(error);
	}

	public end(): void {
		this.closes.push("end");
	}

	public destroy(): void {
		this.closes.push("destroy");
	}

	/** The certificate as Node's `tls` reports it (its field names are Node's). */
	public getPeerCertificate(): Pick<PeerCertificate, "valid_to"> {
		return { valid_to: this.certificate };
	}
}

/** `tcpReachable`'s connector over one scripted socket, recording what it was asked to reach. */
function tcpOver(socket: ScriptedSocket, asked: object[]): TcpConnect {
	return (options): ScriptedSocket => {
		asked.push(options);
		return socket;
	};
}

/** `tlsDaysLeft`'s connector over one scripted socket, keeping the handshake callback for the test to fire. */
function tlsOver(socket: ScriptedSocket, asked: object[]): TlsConnect {
	return (options, onSecure): ScriptedSocket => {
		asked.push(options);
		socket.onSecure = onSecure;
		return socket;
	};
}

const PortSchema = z.custom<AddressInfo>((address) => z.object({ port: z.number() }).safeParse(address).success);

let tcp: TcpServer;
let http: HttpServer;
let tcpPort: number;
let httpPort: number;

beforeAll(async () => {
	tcp = createTcpServer((socket): void => {
		socket.end();
	});
	http = createHttpServer((_request, response): void => {
		response.writeHead(OK).end("ok");
	});
	await Promise.all([
		new Promise<void>((resolve): void => {
			tcp.listen(0, "127.0.0.1", resolve);
		}),
		new Promise<void>((resolve): void => {
			http.listen(0, "127.0.0.1", resolve);
		}),
	]);
	tcpPort = PortSchema.parse(tcp.address()).port;
	httpPort = PortSchema.parse(http.address()).port;
});

afterAll(async () => {
	await Promise.all([
		new Promise<void>((resolve): void => {
			tcp.close((): void => {
				resolve();
			});
		}),
		new Promise<void>((resolve): void => {
			http.close((): void => {
				resolve();
			});
		}),
	]);
});

describe("PostgresProbe", () => {
	const ROW = {
		connectionsUsed: "12",
		connectionsMax: 100,
		cacheHitPercent: "99.5",
		sizeBytes: 5_000n,
		longestQuerySeconds: null,
		slowQueries: 0,
		deadlocks: "1",
	};
	const TABLES = [{ name: "User", bytes: "4096" }];

	function probe(prisma: RecordingPrisma, yesterday: number | null): PostgresProbe {
		return new PostgresProbe(
			async (work) => work(prisma.client),
			(): Promise<number | null> => Promise.resolve(yesterday),
		);
	}

	it("reads the catalog statistics, the largest tables and the growth since the day before", async () => {
		const prisma = new RecordingPrisma().answer("$queryRaw", [ROW], TABLES);

		await expect(probe(prisma, 3_000).probe()).resolves.toMatchObject({
			configured: true,
			up: true,
			stats: {
				dependency: "POSTGRES",
				connectionsUsed: 12,
				connectionsMax: 100,
				cacheHitPercent: 99.5,
				sizeBytes: 5_000,
				longestQuerySeconds: null,
				slowQueries: 0,
				deadlocks: 1,
				growthBytesPerDay: 2_000,
				largestTables: [{ name: "User", bytes: 4_096 }],
			},
		});
		expect(prisma.sqlOf("$queryRaw")).toHaveLength(TABLES.length + 1);
	});

	it("caps the cache hit rate at 100%, and leaves growth unknown without yesterday's size or a hit rate unknown without reads", async () => {
		const capped = await probe(new RecordingPrisma().answer("$queryRaw", [{ ...ROW, cacheHitPercent: "100.4" }], TABLES), null).probe();
		const unknown = await probe(new RecordingPrisma().answer("$queryRaw", [{ ...ROW, cacheHitPercent: null }], TABLES), null).probe();

		expect(capped).toMatchObject({ up: true, stats: { cacheHitPercent: PERCENT, growthBytesPerDay: null } });
		expect(unknown).toMatchObject({ up: true, stats: { cacheHitPercent: null } });
	});

	it("is down, with the reason, when the catalogs answer something unreadable", async () => {
		const result = await probe(new RecordingPrisma().answer("$queryRaw", [], TABLES), null).probe();

		expect(result).toMatchObject({ configured: true, up: false, latencyMs: null });
	});
});

describe("RedisProbe", () => {
	it("is not configured without Redis", async () => {
		await expect(new RedisProbe(null).probe()).resolves.toStrictEqual({ configured: false });
	});

	it("reads memory, hit rate, evictions, throughput and clients from INFO", async () => {
		const info = [
			"# Memory",
			"used_memory:1048576",
			"maxmemory:2097152",
			"keyspace_hits:90",
			"keyspace_misses:10",
			"evicted_keys:3",
			"instantaneous_ops_per_sec:42",
			"connected_clients:7",
		].join("\r\n");

		await expect(new RedisProbe({ info: (): Promise<string> => Promise.resolve(info) }).probe()).resolves.toMatchObject({
			up: true,
			stats: {
				dependency: "REDIS",
				usedMemoryBytes: 1_048_576,
				maxMemoryBytes: 2_097_152,
				hitRatePercent: 90,
				evictedKeys: 3,
				opsPerSecond: 42,
				connectedClients: 7,
			},
		});
	});

	it("reads no limit (maxmemory 0), no hit rate before any lookup, and zero for a missing or unreadable counter", async () => {
		const info = "maxmemory:0\nused_memory:lots";

		await expect(new RedisProbe({ info: (): Promise<string> => Promise.resolve(info) }).probe()).resolves.toMatchObject({
			stats: { usedMemoryBytes: 0, maxMemoryBytes: null, hitRatePercent: null, evictedKeys: 0, opsPerSecond: 0, connectedClients: 0 },
		});
		await expect(new RedisProbe({ info: (): Promise<string> => Promise.resolve("") }).probe()).resolves.toMatchObject({ stats: { maxMemoryBytes: null } });
	});

	it("is down when Redis does not answer within the probe's time", async () => {
		vi.useFakeTimers();
		try {
			const result = new RedisProbe({ info: (): Promise<string> => new Promise<string>((): void => {}) }).probe();
			await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);

			await expect(result).resolves.toMatchObject({ configured: true, up: false, latencyMs: null, error: `no answer within ${String(PROBE_TIMEOUT_MS)} ms` });
		} finally {
			vi.useRealTimers();
		}
	});

	it("parses INFO lines, skipping comments and blank lines", () => {
		expect(parseRedisInfo("# Server\r\nredis_version:7.2.4\r\n\r\nrole: master ")).toStrictEqual(
			new Map([
				["redis_version", "7.2.4"],
				["role", "master"],
			]),
		);
	});
});

describe("QueuesProbe", () => {
	it("is not configured without Redis", async () => {
		await expect(new QueuesProbe(null).probe()).resolves.toStrictEqual({ configured: false });
	});

	it("counts each queue's waiting, active, delayed and failed jobs, a missing count as zero", async () => {
		const queues = [
			{ name: "email.send", getJobCounts: (): Promise<Record<string, number>> => Promise.resolve({ waiting: 4, active: 1, delayed: 2, failed: 5 }) },
			{ name: "files.cleanup", getJobCounts: (): Promise<Record<string, number>> => Promise.resolve({}) },
		];

		await expect(new QueuesProbe(queues).probe()).resolves.toMatchObject({
			up: true,
			stats: {
				dependency: "QUEUES",
				queues: [
					{ name: "email.send", waiting: 4, active: 1, delayed: 2, failed: 5 },
					{ name: "files.cleanup", waiting: 0, active: 0, delayed: 0, failed: 0 },
				],
			},
		});
	});
});

describe("KafkaProbe", () => {
	it("is not configured while the producer is off", async () => {
		const producer = { isEnabled: (): boolean => false, ping: (): Promise<{ readonly reachable: true }> => Promise.resolve({ reachable: true }) };

		await expect(new KafkaProbe(producer, 3).probe()).resolves.toStrictEqual({ configured: false });
	});

	it("is up with the broker count when the producer reaches Kafka, and down with the producer's reason when it cannot", async () => {
		const reachable = { isEnabled: (): boolean => true, ping: (): Promise<{ readonly reachable: true }> => Promise.resolve({ reachable: true }) };
		const unreachable = {
			isEnabled: (): boolean => true,
			ping: (): Promise<{ readonly reachable: false; readonly reason: string }> => Promise.resolve({ reachable: false, reason: "no brokers" }),
		};

		await expect(new KafkaProbe(reachable, 3).probe()).resolves.toMatchObject({ up: true, stats: { dependency: "KAFKA", brokers: 3, consumerLag: null } });
		await expect(new KafkaProbe(unreachable, 3).probe()).resolves.toMatchObject({ configured: true, up: false, latencyMs: null, error: "no brokers" });
	});
});

describe("tcpReachable and RabbitMqProbe", () => {
	it("connects and closes, and rejects on a timeout (destroying the socket) or a connection error", async () => {
		const asked: object[] = [];
		const connecting = new ScriptedSocket();
		const reached = tcpReachable("rabbit.internal", 5672, tcpOver(connecting, asked));
		connecting.fire("connect");
		await expect(reached).resolves.toBeUndefined();
		expect(connecting.closes).toStrictEqual(["end"]);
		expect(asked).toStrictEqual([{ host: "rabbit.internal", port: 5672, timeout: PROBE_TIMEOUT_MS }]);

		const silent = new ScriptedSocket();
		const timedOut = tcpReachable("rabbit.internal", 5672, tcpOver(silent, asked));
		silent.fire("timeout");
		await expect(timedOut).rejects.toThrow("rabbit.internal:5672 did not answer");
		expect(silent.closes).toStrictEqual(["destroy"]);

		const refusing = new ScriptedSocket();
		const refused = tcpReachable("rabbit.internal", 5672, tcpOver(refusing, asked));
		refusing.fire("error", new Error("connect ECONNREFUSED"));
		await expect(refused).rejects.toThrow("connect ECONNREFUSED");
	});

	it("opens a real TCP connection by default", async () => {
		await expect(tcpReachable("127.0.0.1", tcpPort)).resolves.toBeUndefined();
	});

	it("is not configured without a broker URL, and otherwise reaches the broker's port (5672 by default)", async () => {
		const reached: string[] = [];
		const reach = (host: string, port: number): Promise<void> => {
			reached.push(`${host}:${String(port)}`);
			return Promise.resolve();
		};

		await expect(new RabbitMqProbe(undefined, reach).probe()).resolves.toStrictEqual({ configured: false });
		await expect(new RabbitMqProbe("amqp://guest:guest@rabbit.internal", reach).probe()).resolves.toMatchObject({
			up: true,
			stats: { dependency: "RABBITMQ", connected: true },
		});
		await expect(new RabbitMqProbe("amqp://guest:guest@rabbit.internal:5673", reach).probe()).resolves.toMatchObject({ up: true });
		await expect(new RabbitMqProbe(`amqp://127.0.0.1:${String(tcpPort)}`).probe()).resolves.toMatchObject({ up: true });
		expect(reached).toStrictEqual(["rabbit.internal:5672", "rabbit.internal:5673"]);
	});
});

describe("tlsDaysLeft", () => {
	it("has no certificate to read over plain http", async () => {
		await expect(tlsDaysLeft(new URL("http://web.example.com"), NOW)).resolves.toBeNull();
	});

	it("counts the whole days until the certificate expires, on port 443 unless the URL names one", async () => {
		const asked: object[] = [];
		const socket = new ScriptedSocket();
		const days = tlsDaysLeft(new URL("https://web.example.com"), NOW, tlsOver(socket, asked));
		socket.onSecure();
		await expect(days).resolves.toBe(CERTIFICATE_DAYS);
		expect(socket.closes).toStrictEqual(["end"]);

		const unreadable = new ScriptedSocket();
		unreadable.certificate = "not a date";
		const unknown = tlsDaysLeft(new URL("https://web.example.com:8443"), NOW, tlsOver(unreadable, asked));
		unreadable.onSecure();
		await expect(unknown).resolves.toBeNull();

		expect(asked).toStrictEqual([
			{ host: "web.example.com", port: 443, servername: "web.example.com", timeout: PROBE_TIMEOUT_MS },
			{ host: "web.example.com", port: 8443, servername: "web.example.com", timeout: PROBE_TIMEOUT_MS },
		]);
	});

	it("rejects on a handshake timeout (destroying the socket) or a connection error", async () => {
		const silent = new ScriptedSocket();
		const timedOut = tlsDaysLeft(new URL("https://web.example.com"), NOW, tlsOver(silent, []));
		silent.fire("timeout");
		await expect(timedOut).rejects.toThrow("TLS handshake timed out");
		expect(silent.closes).toStrictEqual(["destroy"]);

		const refusing = new ScriptedSocket();
		const refused = tlsDaysLeft(new URL("https://web.example.com"), NOW, tlsOver(refusing, []));
		refusing.fire("error", new Error("certificate has expired"));
		await expect(refused).rejects.toThrow("certificate has expired");
	});

	it("opens a real TLS connection by default (a plain TCP listener fails the handshake)", async () => {
		await expect(tlsDaysLeft(new URL(`https://127.0.0.1:${String(tcpPort)}`))).rejects.toThrow();
	});
});

describe("EndpointsProbe", () => {
	it("checks each address: its status, its latency and its certificate", async () => {
		const answers = new Map<string, number>([
			["https://api.example.com/health/live", OK],
			["https://web.example.com", SERVICE_UNAVAILABLE],
		]);
		const fetchImpl = (url: string): Promise<{ status: number }> => {
			const status = answers.get(url);
			return status === undefined ? Promise.reject(new Error("getaddrinfo ENOTFOUND")) : Promise.resolve({ status });
		};
		const certificateDays = (url: URL): Promise<number | null> =>
			url.hostname === "api.example.com" ? Promise.resolve(CERTIFICATE_DAYS) : Promise.reject(new Error("handshake failed"));

		const result = await new EndpointsProbe(
			["https://api.example.com/health/live", "https://web.example.com", "https://gone.example.com"],
			fetchImpl,
			certificateDays,
		).probe();

		expect(result).toMatchObject({
			up: true,
			stats: {
				dependency: "ENDPOINTS",
				endpoints: [
					{ url: "https://api.example.com/health/live", up: true, status: OK, tlsDaysLeft: CERTIFICATE_DAYS },
					{ url: "https://web.example.com", up: false, status: SERVICE_UNAVAILABLE, tlsDaysLeft: null },
					{ url: "https://gone.example.com", up: false, status: null, latencyMs: null, tlsDaysLeft: null },
				],
			},
		});
	});

	it("fetches for real by default", async () => {
		const url = `http://127.0.0.1:${String(httpPort)}/`;

		await expect(new EndpointsProbe([url]).probe()).resolves.toMatchObject({ up: true, stats: { endpoints: [{ url, up: true, status: OK, tlsDaysLeft: null }] } });
	});
});
