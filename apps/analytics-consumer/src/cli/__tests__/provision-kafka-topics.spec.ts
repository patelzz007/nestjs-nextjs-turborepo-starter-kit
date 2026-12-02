// The `kafka:provision-topics` script's wiring: it reads the topic shape, provisions every platform topic through
// one admin client, logs what it did and always closes the client. Provisioning itself runs against a real broker
// in the Kafka e2e suite.
import { KAFKA_TOPICS } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { KafkaTopicSpec } from "@workspace/messaging/kafka";

/** What the replaced modules saw, and whether provisioning fails. */
interface TopicsState {
	readonly specs: KafkaTopicSpec[][];
	closed: number;
	flushed: number;
	failure: Error | null;
}

const state = vi.hoisted((): TopicsState => ({ specs: [], closed: 0, flushed: 0, failure: null }));

vi.mock("@workspace/messaging/kafka", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/messaging/kafka")>()),
	provisionKafkaTopics: (_admin: object, specs: readonly KafkaTopicSpec[]): Promise<{ created: string[]; alreadyPresent: string[] }> => {
		state.specs.push([...specs]);
		if (state.failure !== null) {
			return Promise.reject(state.failure);
		}
		const [first, ...rest] = specs;
		return Promise.resolve({ created: first === undefined ? [] : [first.topic], alreadyPresent: rest.map((spec) => spec.topic) });
	},
}));

vi.mock("../../infrastructure/kafka", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../infrastructure/kafka")>()),
	createKafkaClient: (): { admin: () => { close: () => Promise<void> }; flushLogs: () => void } => ({
		admin: () => ({
			close: (): Promise<void> => {
				state.closed += 1;
				return Promise.resolve();
			},
		}),
		flushLogs: (): void => {
			state.flushed += 1;
		},
	}),
}));

/** Runs the script once and lets it finish. */
async function runScript(): Promise<{ readonly logged: string[]; readonly stderr: string[] }> {
	const logged: string[] = [];
	const stderr: string[] = [];
	vi.spyOn(console, "log").mockImplementation((line: string): void => void logged.push(line));
	vi.spyOn(console, "error").mockImplementation((line: string): void => void logged.push(line));
	vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array): boolean => stderr.push(String(chunk)) > 0);
	vi.resetModules();
	await import("../provision-kafka-topics");
	await new Promise((resolve) => {
		setImmediate(resolve);
	});
	return { logged, stderr };
}

beforeEach((): void => {
	state.specs.length = 0;
	state.closed = 0;
	state.flushed = 0;
	state.failure = null;
	process.exitCode = undefined;
	vi.stubEnv("KAFKA_BROKERS", "localhost:9092");
	vi.stubEnv("KAFKA_TOPIC_PARTITIONS", "6");
	vi.stubEnv("KAFKA_TOPIC_REPLICATION_FACTOR", "3");
	vi.stubEnv("KAFKA_TOPIC_RETENTION_DAYS", "7");
});

afterEach((): void => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	process.exitCode = undefined;
});

describe("kafka:provision-topics", () => {
	it("provisions every platform topic with the configured shape, logs the outcome and closes the client", async () => {
		const { logged } = await runScript();

		expect(state.specs.at(0)?.map((spec) => spec.topic)).toEqual([...KAFKA_TOPICS]);
		expect(state.specs.at(0)?.every((spec) => spec.partitions === 6 && spec.replicationFactor === 3 && spec.retentionMs === 7 * 86_400_000)).toBe(true);
		expect(logged.join()).toContain('"event":"analytics.kafka_topics_provisioned"');
		expect(state.closed).toBe(1);
		expect(state.flushed).toBe(1);
		expect(process.exitCode).toBeUndefined();
	});

	it("needs the partitions and replication factor spelled out: prints what is missing and exits 1", async () => {
		vi.stubEnv("KAFKA_TOPIC_PARTITIONS", "");

		const { stderr } = await runScript();

		expect(stderr.join()).toContain("KAFKA_TOPIC_PARTITIONS");
		expect(state.specs).toEqual([]);
		expect(process.exitCode).toBe(1);
	});

	it("still closes the client, logs the reason and exits 1 when provisioning fails", async () => {
		state.failure = new Error("topic platform.events has 3 partitions, expected 6");

		const { logged } = await runScript();

		expect(logged.join()).toContain("expected 6");
		expect(state.closed).toBe(1);
		expect(state.flushed).toBe(1);
		expect(process.exitCode).toBe(1);
	});
});
