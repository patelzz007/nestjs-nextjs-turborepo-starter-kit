// `pnpm --filter @workspace/analytics-consumer kafka:provision-topics`
// Creates every missing platform.* topic with KAFKA_TOPIC_PARTITIONS,
// KAFKA_TOPIC_REPLICATION_FACTOR and KAFKA_TOPIC_RETENTION_DAYS, then verifies
// the shape of every topic. Idempotent; never alters an existing topic.
import { provisionKafkaTopics } from "@kit/messaging/kafka";
import { CaughtValueSchema, caughtValueMessage, EnvValidationError } from "@workspace/shared";

import { loadTopicProvisioningEnv } from "../infrastructure/env";
import { createKafkaClient, platformTopicSpecs } from "../infrastructure/kafka";
import { createConsoleJsonLogger } from "../infrastructure/logger";

const SERVICE_NAME = "analytics-consumer.kafka-provision-topics";
const FAILURE_EXIT_CODE = 1;

/**
 * The command: validate the env, create the missing `platform.*` topics, verify every topic's shape, log what was
 * created; any failure sets a non-zero exit code.
 *
 * **Design:** a thin composition root over `@kit/messaging`'s `provisionKafkaTopics` (SRP); the admin client is
 * always closed and the Kafka log flushed.
 */
async function run(): Promise<void> {
	const logger = createConsoleJsonLogger(SERVICE_NAME);
	try {
		const env = loadTopicProvisioningEnv();
		const kafkaClient = createKafkaClient(env.kafka, logger);
		const admin = kafkaClient.admin();
		try {
			const specs = platformTopicSpecs(env.partitions, env.replicationFactor, env.kafka.topicRetentionDays);
			const result = await provisionKafkaTopics(admin, specs, env.kafka.adminTimeoutMs);
			logger.info({
				event: "analytics.kafka_topics_provisioned",
				created: result.created.join(","),
				alreadyPresent: result.alreadyPresent.join(","),
				partitions: env.partitions,
				replicationFactor: env.replicationFactor,
				retentionDays: env.kafka.topicRetentionDays,
			});
		} finally {
			await admin.close();
			kafkaClient.flushLogs();
		}
	} catch (error) {
		if (error instanceof EnvValidationError) {
			process.stderr.write(`${error.message}\n`);
		} else {
			logger.error({ event: "analytics.kafka_topic_provisioning_failed", error: caughtValueMessage(CaughtValueSchema.safeParse(error).data) });
		}
		process.exitCode = FAILURE_EXIT_CODE;
	}
}

void run();
