// ============================================
// node/graceful-shutdown.ts - one graceful shutdown of a Node service, on SIGINT / SIGTERM / SIGHUP
// ============================================
// Framework-free: the application is anything with `close()` (a NestJS app, a Fastify instance, a worker pool), the
// readiness probe and the log are ports. The order is what a load balancer and in-flight work need: stop being
// routed to, finish what is running, close the connections, exit.
//
// Design: SRP — the shutdown sequence only; DIP — every collaborator (app, probe, log, process, exit) is a port;
// Template Method in function form — the steps are fixed, the collaborators vary.

import { CaughtValueSchema } from "../contracts/caught-value";
import { readCaughtErrorMessage } from "../application/errors/caught-error";

/** What closes on shutdown: finishes its work in progress, then releases what that work uses. */
export interface ClosableApplication {
	close(): Promise<void>;
}

/** Minimal readiness surface used while the server shuts down. */
export interface ShutdownReadinessProbe {
	markNotReady(): void;
}

/** The two log levels a shutdown writes. */
export interface ShutdownLog {
	info(message: string): void;
	error(message: string): void;
}

/** Exit code after a clean shutdown. */
export const SHUTDOWN_EXIT_OK = 0;
/** Exit code when shutdown failed or timed out. */
export const SHUTDOWN_EXIT_FAILURE = 1;

/** Everything one shutdown run touches — injected so the sequence is testable without a process. */
export interface GracefulShutdownDependencies {
	readonly app: ClosableApplication;
	readonly readiness: ShutdownReadinessProbe;
	readonly log: ShutdownLog;
	readonly shutdownTimeoutMs: number;
	readonly exit: (code: number) => void;
}

/**
 * One graceful shutdown, in order:
 *
 * 1. mark the instance not ready (the load balancer stops routing to it);
 * 2. `app.close()`, which finishes the work in progress before it closes anything that work uses (queue workers
 *    stop and their running jobs finish, timers stop, the HTTP server stops and its in-flight requests finish,
 *    buffers flush, and only then the connections close);
 * 3. exit — `0` when clean, `1` on failure or after `shutdownTimeoutMs`.
 *
 * **How to use:** `await runGracefulShutdown("SIGTERM", { app, readiness, log, shutdownTimeoutMs, exit })`.
 * **Where to use:** directly in tests and e2e specs; services use {@link registerGracefulShutdown}.
 * **Design:** SRP — the sequence; DIP — collaborators are ports; fail-safe — a hung close still exits.
 */
export async function runGracefulShutdown(signal: NodeJS.Signals, deps: GracefulShutdownDependencies): Promise<void> {
	deps.readiness.markNotReady();
	deps.log.info(`Received ${signal} — shutting down gracefully (timeout ${String(deps.shutdownTimeoutMs)}ms)…`);

	const forceExitTimer: NodeJS.Timeout = setTimeout((): void => {
		deps.log.error(`Graceful shutdown timed out after ${String(deps.shutdownTimeoutMs)}ms — forcing exit`);
		deps.exit(SHUTDOWN_EXIT_FAILURE);
	}, deps.shutdownTimeoutMs);

	try {
		await deps.app.close();
		clearTimeout(forceExitTimer);
		deps.log.info("Graceful shutdown complete — HTTP server and connections closed");
		deps.exit(SHUTDOWN_EXIT_OK);
	} catch (error) {
		clearTimeout(forceExitTimer);
		deps.log.error(`Graceful shutdown failed: ${readCaughtErrorMessage(CaughtValueSchema.safeParse(error).data)}`);
		deps.exit(SHUTDOWN_EXIT_FAILURE);
	}
}

/** The process a shutdown belongs to: the signals that start it, and how it ends (`process` itself in a service). */
export interface ShutdownProcess {
	once(signal: NodeJS.Signals, listener: () => void): object;
	exit(code: number): void;
}

/** The signals that start a graceful shutdown. */
export const SHUTDOWN_SIGNALS: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];

/**
 * Registers SIGINT / SIGTERM / SIGHUP handlers on `host` that run {@link runGracefulShutdown} once (a second signal
 * while shutting down is ignored).
 *
 * **How to use:** `registerGracefulShutdown(app, health, log, config.shutdownTimeoutMs, process);` after `listen()`.
 * **Where to use:** a service's bootstrap, once.
 * **Design:** SRP — wiring signals to the sequence; DIP — `host` is a port (`process` in production, a fake in tests).
 */
export function registerGracefulShutdown(
	app: ClosableApplication,
	readiness: ShutdownReadinessProbe,
	log: ShutdownLog,
	shutdownTimeoutMs: number,
	host: ShutdownProcess,
): void {
	let shutdownStarted = false;
	const deps: GracefulShutdownDependencies = {
		app,
		readiness,
		log,
		shutdownTimeoutMs,
		exit: (code: number): void => {
			host.exit(code);
		},
	};

	for (const signal of SHUTDOWN_SIGNALS) {
		host.once(signal, (): void => {
			if (shutdownStarted) {
				return;
			}
			shutdownStarted = true;
			void runGracefulShutdown(signal, deps);
		});
	}
}
