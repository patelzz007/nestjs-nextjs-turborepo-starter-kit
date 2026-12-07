// `pnpm --filter @workspace/analytics-consumer db:provision-login`
// Creates / updates the consumer's least-privilege Postgres login from
// ANALYTICS_CONSUMER_DATABASE_URL, using ANALYTICS_CONSUMER_DB_ADMIN_URL.
import { CaughtValueSchema, caughtValueMessage, EnvValidationError } from "@workspace/shared";
import pg from "pg";

import { parseConsumerLogin, provisionConsumerLogin } from "../infrastructure/db-login";
import { loadDbLoginProvisioningEnv } from "../infrastructure/env";
import { createConsoleJsonLogger } from "../infrastructure/logger";

const SERVICE_NAME = "analytics-consumer.db-provision-login";
const FAILURE_EXIT_CODE = 1;

/**
 * The command: validate the env, connect as the admin, provision the login, log the outcome; any failure sets a
 * non-zero exit code (an env problem prints the variable list, never a value).
 *
 * **Design:** a thin composition root — the work is `provisionConsumerLogin` (SRP); the admin connection is always
 * closed.
 */
async function run(): Promise<void> {
	const logger = createConsoleJsonLogger(SERVICE_NAME);
	try {
		const env = loadDbLoginProvisioningEnv();
		const login = parseConsumerLogin(env.consumerUrl);
		const admin = new pg.Client({ connectionString: env.adminUrl });
		await admin.connect();
		try {
			const outcome = await provisionConsumerLogin(admin, login);
			logger.info({ event: "analytics.db_login_provisioned", role: login.roleName, outcome });
		} finally {
			await admin.end();
		}
	} catch (error) {
		if (error instanceof EnvValidationError) {
			process.stderr.write(`${error.message}\n`);
		} else {
			logger.error({ event: "analytics.db_login_provisioning_failed", error: caughtValueMessage(CaughtValueSchema.safeParse(error).data) });
		}
		process.exitCode = FAILURE_EXIT_CODE;
	}
}

void run();
