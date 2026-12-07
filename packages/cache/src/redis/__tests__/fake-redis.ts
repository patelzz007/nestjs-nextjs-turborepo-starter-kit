import Redis from "ioredis";
import { vi } from "vitest";

/**
 * TEST-ONLY. A real ioredis client that never connects (`lazyConnect`), with its pub/sub calls stubbed: `subscribe` /
 * `unsubscribe` track the channel list, and an incoming message is simulated with `emit(channel, payload)`. (Kit
 * tests cannot import a product's test helpers, so the kit keeps its own.)
 */
export class FakeRedis {
	public readonly client: Redis = new Redis({ lazyConnect: true });
	public readonly subscriptions: string[] = [];

	public constructor() {
		vi.spyOn(this.client, "connect").mockResolvedValue(undefined);
		vi.spyOn(this.client, "subscribe").mockImplementation((channel: string | Buffer) => {
			this.subscriptions.push(String(channel));
			return Promise.resolve(1);
		});
		vi.spyOn(this.client, "unsubscribe").mockImplementation((channel: string | Buffer) => {
			this.subscriptions.splice(this.subscriptions.indexOf(String(channel)), 1);
			return Promise.resolve(0);
		});
	}

	public emit(channel: string, payload: string): void {
		this.client.emit("message", channel, payload);
	}
}
