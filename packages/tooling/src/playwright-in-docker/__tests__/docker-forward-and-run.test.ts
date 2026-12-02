import { EventEmitter } from "node:events";
import net from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { runCli } from "../../__tests__/cli-harness.ts";

/** The container's "host" is this machine here: the forwards connect to local ports. */
vi.mock("../playwright-in-docker.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../playwright-in-docker.ts")>()),
	DOCKER_HOST_NAME: "127.0.0.1",
}));

interface Launch {
	readonly command: string;
	readonly args: readonly string[];
	readonly child: EventEmitter;
}
const launches = vi.hoisted((): Launch[] => []);
vi.mock("node:child_process", () => ({
	spawn: (command: string, args: readonly string[]): EventEmitter => {
		const child = new EventEmitter();
		launches.push({ command, args, child });
		return child;
	},
}));

const load = (): Promise<object> => import("../docker-forward-and-run.ts");

/** A server on a free local port; `echo` sends back what it receives. */
async function serve(echo: boolean): Promise<net.Server> {
	const server = net.createServer((socket) => {
		if (echo) {
			socket.pipe(socket);
		}
	});
	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve);
	});
	return server;
}

function portOf(server: net.Server): number {
	return z.object({ port: z.number() }).parse(server.address()).port;
}

async function freePort(): Promise<number> {
	const server = await serve(false);
	const port = portOf(server);
	await new Promise<void>((resolve) => {
		server.close(() => {
			resolve();
		});
	});
	return port;
}

/** Sends a line through a forwarded port and gives back what returned, or "closed" when the forward hung up. */
function roundTrip(port: number): Promise<string> {
	return new Promise((resolve) => {
		const socket = net.connect(port, "127.0.0.1", () => {
			socket.write("ping");
		});
		socket.once("data", (data) => {
			socket.destroy();
			resolve(data.toString("utf8"));
		});
		socket.once("close", () => {
			resolve("closed");
		});
	});
}

describe("docker-forward-and-run", () => {
	const servers: net.Server[] = [];

	beforeEach(() => {
		launches.length = 0;
	});

	afterEach(() => {
		for (const server of servers.splice(0)) {
			server.close();
		}
	});

	it("forwards each container port to the host's, runs the command, and exits with its code", async () => {
		const upstream = await serve(true);
		servers.push(upstream);
		const containerPort = await freePort();
		const deadPort = await freePort();
		const deadContainerPort = await freePort();

		const started = await runCli(load, [`${String(containerPort)}:${String(portOf(upstream))},${String(deadContainerPort)}:${String(deadPort)}`, "node", "cli.js", "test"], {
			exitThrows: false,
			until: () => launches.length > 0,
		});
		expect(started.exitCode).toBeUndefined();
		const [launch] = launches;
		expect(launch).toMatchObject({ command: "node", args: ["cli.js", "test"] });

		await expect(roundTrip(containerPort)).resolves.toBe("ping");
		await expect(roundTrip(deadContainerPort)).resolves.toBe("closed");

		const exits: (number | null | undefined)[] = [];
		const realExit = Object.getOwnPropertyDescriptor(process, "exit") ?? {};
		Object.defineProperty(process, "exit", {
			configurable: true,
			writable: true,
			value: (code?: number | null): void => {
				exits.push(code);
			},
		});
		launch?.child.emit("exit", null);
		launch?.child.emit("exit", 4);
		Object.defineProperty(process, "exit", realExit);
		expect(exits).toEqual([1, 4]);
	});

	it("refuses to start without a command", async () => {
		const run = await runCli(load, ["3000:3000"]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain("Usage:");
		expect(launches).toEqual([]);
	});

	it("fails when a container port is already taken", async () => {
		const taken = await serve(false);
		servers.push(taken);

		await expect(runCli(load, [`${String(portOf(taken))}:1`, "node"])).rejects.toThrow("EADDRINUSE");
		expect(launches).toEqual([]);
	});
});
