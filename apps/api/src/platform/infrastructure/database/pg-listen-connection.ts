// A dedicated `pg` client that LISTENs on PostgreSQL channels — the live
// signals of the audit trail (prisma/security/triggers.ts) and of
// GitHub pull requests (the webhook receiver's pg_notify). Not from a pool: a
// LISTEN belongs to its session, and a pooled client would be handed to other
// work. Every API instance listens, so a NOTIFY reaches all of them.

import { Client, type ClientConfig, type Notification } from "pg";

/** What a listener needs of the connection — a fake implements it in tests. */
export interface ListenConnection {
	connect(): Promise<void>;
	/** Starts receiving one channel's notifications. */
	listen(channel: string): Promise<void>;
	/** Each notification's channel and payload (`null` when sent without one). */
	onNotification(listener: (channel: string, payload: string | null) => void): void;
	/** The connection failed (`error`) or ended (`null`); it will not recover by itself. */
	onClose(listener: (error: Error | null) => void): void;
	close(): Promise<void>;
}

/** Opens a new, not yet connected, listen connection. */
export type OpenListenConnection = () => ListenConnection;

/** A channel name is an identifier: LISTEN cannot take it as a bound parameter, so only plain identifiers are accepted. */
const CHANNEL_PATTERN = /^[a-z_][a-z0-9_]*$/;

/** The part of a `pg` client a listen connection uses (a test hands in a scripted one; unit tests reach no database). */
export interface PgListenClient {
	/** Resolves once connected (`pg` resolves the client itself, which the connection ignores). */
	connect(): Promise<object | undefined>;
	query(text: string): Promise<object>;
	on(event: "notification", listener: (notification: Notification) => void): object;
	on(event: "error", listener: (error: Error) => void): object;
	on(event: "end", listener: () => void): object;
	end(): Promise<void>;
}

/** A real `pg` client for `config` (not yet connected). */
function pgListenClient(config: ClientConfig): PgListenClient {
	return new Client(config);
}

export class PgListenConnection implements ListenConnection {
	private readonly client: PgListenClient;

	/** `applicationName` names the session in `pg_stat_activity` (`audit-trail-listener`, …). */
	public constructor(connectionString: string, applicationName: string, open: (config: ClientConfig) => PgListenClient = pgListenClient) {
		this.client = open({ connectionString, application_name: applicationName });
	}

	public async connect(): Promise<void> {
		await this.client.connect();
	}

	public async listen(channel: string): Promise<void> {
		if (!CHANNEL_PATTERN.test(channel)) {
			throw new Error(`Not a channel name: ${channel}`);
		}
		await this.client.query(`LISTEN ${channel}`);
	}

	public onNotification(listener: (channel: string, payload: string | null) => void): void {
		this.client.on("notification", (notification: Notification): void => {
			listener(notification.channel, notification.payload ?? null);
		});
	}

	public onClose(listener: (error: Error | null) => void): void {
		this.client.on("error", (error: Error): void => {
			listener(error);
		});
		this.client.on("end", (): void => {
			listener(null);
		});
	}

	public async close(): Promise<void> {
		await this.client.end();
	}
}
