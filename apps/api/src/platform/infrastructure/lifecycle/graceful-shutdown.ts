import type { NestFastifyApplication } from "@nestjs/platform-fastify";

import { CaughtValueSchema } from "@workspace/shared";

import { readCaughtErrorMessage } from "../utils/caught-error";
import type { LogService } from "../logging/logs.service";

/** Minimal readiness surface used while the HTTP server shuts down. */
export interface ShutdownReadinessProbe {
	markNotReady(): void;
}

/** Exit code after a clean shutdown. */
const EXIT_OK = 0;
/** Exit code when shutdown failed or timed out. */
const EXIT_FAILURE = 1;

/** Everything one shutdown run touches — injected so the sequence is testable without a process. */
export interface GracefulShutdownDependencies {
	readonly app: Pick<NestFastifyApplication, "close">;
	readonly readiness: ShutdownReadinessProbe;
	readonly log: Pick<LogService, "info" | "error">;
	readonly shutdownTimeoutMs: number;
	readonly exit: (code: number) => void;
}

/**
 * One graceful shutdown, in order:
 *
 * 1. mark the instance not ready (the load balancer stops routing to it);
 * 2. `app.close()`, which finishes the work in progress before it closes anything that work uses (ADR 095):
 *    queue workers stop and their running jobs finish, cron and interval ticks stop and the running ones finish,
 *    the HTTP server stops and its in-flight requests finish, buffers flush, and only then the connections
 *    (database, Kafka, Redis) close;
 * 3. exit — `0` when clean, `1` on failure or after `shutdownTimeoutMs`.
 */
export async function runGracefulShutdown(signal: NodeJS.Signals, deps: GracefulShutdownDependencies): Promise<void> {
	deps.readiness.markNotReady();
	deps.log.info(`Received ${signal} — shutting down gracefully (timeout ${String(deps.shutdownTimeoutMs)}ms)…`);

	const forceExitTimer: NodeJS.Timeout = setTimeout((): void => {
		deps.log.error(`Graceful shutdown timed out after ${String(deps.shutdownTimeoutMs)}ms — forcing exit`);
		deps.exit(EXIT_FAILURE);
	}, deps.shutdownTimeoutMs);

	try {
		await deps.app.close();
		clearTimeout(forceExitTimer);
		deps.log.info("Graceful shutdown complete — HTTP server and connections closed");
		deps.exit(EXIT_OK);
	} catch (error) {
		clearTimeout(forceExitTimer);
		deps.log.error(`Graceful shutdown failed: ${readCaughtErrorMessage(CaughtValueSchema.safeParse(error).data)}`);
		deps.exit(EXIT_FAILURE);
	}
}

/** The process a shutdown belongs to: the signals that start it, and how it ends (`process` itself in the app). */
export interface ShutdownProcess {
	once(signal: NodeJS.Signals, listener: () => void): object;
	exit(code: number): void;
}

/** The signals that start a graceful shutdown. */
const SHUTDOWN_SIGNALS: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];

/**
 * Registers SIGINT / SIGTERM / SIGHUP handlers on `host` that run {@link runGracefulShutdown}
 * once. `shutdownTimeoutMs` comes from the validated config (`SHUTDOWN_TIMEOUT_MS`).
 */
export function registerGracefulShutdown(
	app: Pick<NestFastifyApplication, "close">,
	healthService: ShutdownReadinessProbe,
	logService: Pick<LogService, "info" | "error">,
	shutdownTimeoutMs: number,
	host: ShutdownProcess,
): void {
	let shutdownStarted = false;
	const deps: GracefulShutdownDependencies = {
		app,
		readiness: healthService,
		log: logService,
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
