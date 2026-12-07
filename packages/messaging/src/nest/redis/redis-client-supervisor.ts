import { CaughtValueSchema, caughtValueMessage } from "@kit/core/contracts";

/** The slice of an ioredis client the supervisor needs (an ioredis `Redis` satisfies it). */
export interface SupervisedRedisClient {
	readonly status: string;
	on(event: "error", listener: (error: Error) => void): this;
	quit(): Promise<string>;
}

/** Where the supervisor reports (a Nest `Logger` satisfies it). */
export interface RedisSupervisorLog {
	log(message: string): void;
	debug(message: string): void;
	error(message: string): void;
}

/** ioredis status of a client that has fully closed. */
const ENDED_STATUS = "end";

/**
 * Owns ONE shared Redis client's lifecycle: the only place it is closed, and
 * the only `error` listener it needs.
 *
 * - While running, an `error` (connection lost, auth failure, …) is a real
 *   problem and is logged at ERROR. Without a listener ioredis would print
 *   "Unhandled error event" to stderr instead.
 * - After {@link close} started, errors are the expected tail of an
 *   intentional shutdown (commands rejected with "Connection is closed",
 *   socket teardown) and are logged at debug only.
 * - {@link close} is idempotent: concurrent and repeated calls share one
 *   QUIT, so a second closer can never race the first into a
 *   "Connection is closed" rejection.
 *
 * **How to use:** `const supervisor = new RedisClientSupervisor(client, "publisher", logger); await supervisor.close()`.
 * **Where to use:** whoever owns a shared client's shutdown (`RedisConnectionLifecycleService`).
 * **Design:** Single Responsibility (one client's lifecycle); memoised close (idempotent); Interface Segregation
 * (`SupervisedRedisClient`).
 */
export class RedisClientSupervisor {
	private _closing: Promise<void> | null = null;
	private readonly _client: SupervisedRedisClient;
	private readonly _label: string;
	private readonly _logger: RedisSupervisorLog;

	/**
	 * Attaches the one `error` listener.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** once per shared client.
	 * **Design:** constructor injection.
	 */
	public constructor(client: SupervisedRedisClient, label: string, logger: RedisSupervisorLog) {
		this._client = client;
		this._label = label;
		this._logger = logger;
		client.on("error", (error: Error): void => {
			if (this._closing !== null) {
				this._logger.debug(`Redis ${label}: ${error.message} (expected during shutdown)`);
				return;
			}
			this._logger.error(`Redis ${label} error: ${error.message}`);
		});
	}

	/**
	 * Whether {@link close} has been called.
	 *
	 * **How to use:** `if (supervisor.isClosing) skip()`.
	 * **Where to use:** callers that must not issue commands during shutdown.
	 * **Design:** read-only property.
	 */
	public get isClosing(): boolean {
		return this._closing !== null;
	}

	/**
	 * QUIT the client once (pending replies are flushed first); later calls await the same close.
	 *
	 * **How to use:** `await supervisor.close()`.
	 * **Where to use:** application shutdown.
	 * **Design:** memoised command (idempotent).
	 */
	public close(): Promise<void> {
		this._closing ??= this.quit();
		return this._closing;
	}

	/**
	 * The one QUIT (skipped when the client already ended; a failure means it was already gone).
	 *
	 * **Design:** helper behind {@link close}.
	 */
	private async quit(): Promise<void> {
		if (this._client.status === ENDED_STATUS) {
			return;
		}
		try {
			await this._client.quit();
			this._logger.log(`Redis ${this._label} disconnected`);
		} catch (error) {
			// QUIT on a connection that is already gone: nothing left to close.
			this._logger.debug(`Redis ${this._label} was already closed: ${caughtValueMessage(CaughtValueSchema.safeParse(error).data)}`);
		}
	}
}
