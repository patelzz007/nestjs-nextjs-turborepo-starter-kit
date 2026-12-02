import type { TypedConfigService } from "../../../config/typed-config.service";
import type { Clock } from "../../../platform/application/clock.port";
import type { DocsSyncDispatcherPort, DocsWebhookHandshakeStorePort } from "../application/ports/docs-publishing.ports";
import { GithubWorkflowDispatcher } from "./github-workflow.dispatcher";
import { InMemoryWebhookHandshakeStore, RedisWebhookHandshakeStore, type HandshakeRedis } from "./webhook-handshake.stores";

/** Starting a docs sync is possible only with the GitHub credential, repository and branch configured together (ADR 084). */
export function createDocsSyncDispatcher(
	config: Pick<TypedConfigService, "docsPublishing">,
	send: (url: string, init: RequestInit) => Promise<Response> = fetch,
): DocsSyncDispatcherPort | null {
	const { dispatch } = config.docsPublishing;
	return dispatch === null ? null : new GithubWorkflowDispatcher(dispatch, send);
}

/** Notion's verification token waits in Redis where it runs (every instance sees it), else in this process. */
export function createWebhookHandshakeStore(
	redis: HandshakeRedis | null,
	config: Pick<TypedConfigService, "auth" | "redisNamespace">,
	clock: Clock,
): DocsWebhookHandshakeStorePort {
	const { jwtAccessSecret } = config.auth;
	return redis === null ? new InMemoryWebhookHandshakeStore(jwtAccessSecret, clock) : new RedisWebhookHandshakeStore(redis, config.redisNamespace, jwtAccessSecret, clock);
}
