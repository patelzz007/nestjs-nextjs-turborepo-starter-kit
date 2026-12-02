import { Logger } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";
import { afterEach, describe, expect, it, vi } from "vitest";

import { describeRoutes, sent, type MessageClass } from "../../../../../../e2e/support/controller-harness";
import { CreateWebhookEndpointCommand } from "../../application/commands/create-webhook-endpoint/create-webhook-endpoint.command";
import { DeleteWebhookEndpointCommand } from "../../application/commands/delete-webhook-endpoint/delete-webhook-endpoint.command";
import { DisableWebhookEndpointCommand } from "../../application/commands/disable-webhook-endpoint/disable-webhook-endpoint.command";
import { EnableWebhookEndpointCommand } from "../../application/commands/enable-webhook-endpoint/enable-webhook-endpoint.command";
import { RedeliverWebhookCommand } from "../../application/commands/redeliver-webhook/redeliver-webhook.command";
import { RotateWebhookSecretCommand } from "../../application/commands/rotate-webhook-secret/rotate-webhook-secret.command";
import { SendWebhookTestCommand } from "../../application/commands/send-webhook-test/send-webhook-test.command";
import { UpdateWebhookEndpointCommand } from "../../application/commands/update-webhook-endpoint/update-webhook-endpoint.command";
import { GetWebhookEndpointQuery } from "../../application/queries/get-webhook-endpoint/get-webhook-endpoint.query";
import { ListWebhookDeliveriesQuery } from "../../application/queries/list-webhook-deliveries/list-webhook-deliveries.query";
import { ListWebhookEndpointsQuery } from "../../application/queries/list-webhook-endpoints/list-webhook-endpoints.query";
import type { SweepResult } from "../../application/services/webhook-delivery-engine";
import { TenantWebhooksController } from "../http/tenant-webhooks.controller";
import { WEBHOOK_SWEEP_INTERVAL_MS, WEBHOOK_SWEEP_SCHEDULER_ID, WebhookSweepScheduler } from "../jobs/webhook-sweep.scheduler";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const MERCHANT = { tenantId: "org-1" };
const SLUG = { tenantSlug: "brew-and-bean" };
const QUERY = { page: 1 };
const ENDPOINT = { ...SLUG, endpointId: "endpoint-1" };
const BODY = { url: "https://example.com/hooks" };
const ON_ENDPOINT = { endpointId: "endpoint-1", tenantId: "org-1" };

/** `execute` with `type` built from the route's actor and `input`. */
function executes(type: MessageClass, input: object): readonly object[] {
	return [sent(type, { actor: ACTOR, input })];
}

describeRoutes(TenantWebhooksController, "controller", [
	{
		handler: "listEndpoints",
		args: [ACTOR, MERCHANT, SLUG, QUERY],
		calls: "execute",
		with: [sent(ListWebhookEndpointsQuery, { actor: ACTOR, tenantId: "org-1", query: QUERY })],
	},
	{
		handler: "getEndpoint",
		args: [ACTOR, MERCHANT, ENDPOINT],
		calls: "execute",
		with: [sent(GetWebhookEndpointQuery, { actor: ACTOR, tenantId: "org-1", endpointId: "endpoint-1" })],
	},
	{ handler: "createEndpoint", args: [ACTOR, MERCHANT, SLUG, BODY], calls: "execute", with: executes(CreateWebhookEndpointCommand, { ...BODY, ...MERCHANT }) },
	{ handler: "updateEndpoint", args: [ACTOR, MERCHANT, ENDPOINT, BODY], calls: "execute", with: executes(UpdateWebhookEndpointCommand, { ...BODY, ...ON_ENDPOINT }) },
	{ handler: "deleteEndpoint", args: [ACTOR, MERCHANT, ENDPOINT], calls: "execute", with: executes(DeleteWebhookEndpointCommand, ON_ENDPOINT) },
	{ handler: "enableEndpoint", args: [ACTOR, MERCHANT, ENDPOINT], calls: "execute", with: executes(EnableWebhookEndpointCommand, ON_ENDPOINT) },
	{ handler: "disableEndpoint", args: [ACTOR, MERCHANT, ENDPOINT], calls: "execute", with: executes(DisableWebhookEndpointCommand, ON_ENDPOINT) },
	{
		handler: "rotateSecret",
		args: [ACTOR, MERCHANT, ENDPOINT, { graceHours: 24 }],
		calls: "execute",
		with: executes(RotateWebhookSecretCommand, { graceHours: 24, ...ON_ENDPOINT }),
	},
	{ handler: "sendTest", args: [ACTOR, MERCHANT, ENDPOINT], calls: "execute", with: executes(SendWebhookTestCommand, ON_ENDPOINT) },
	{
		handler: "listDeliveries",
		args: [ACTOR, MERCHANT, SLUG, QUERY],
		calls: "execute",
		with: [sent(ListWebhookDeliveriesQuery, { actor: ACTOR, tenantId: "org-1", query: QUERY })],
	},
	{
		handler: "redeliver",
		args: [ACTOR, MERCHANT, { ...SLUG, deliveryId: "delivery-1" }],
		calls: "execute",
		with: executes(RedeliverWebhookCommand, { deliveryId: "delivery-1", tenantId: "org-1" }),
	},
]);

/** A delivery engine whose sweep and purge answer what the test sets, counting sweeps. */
class FakeEngine {
	public sweeps = 0;
	public sweep: () => Promise<SweepResult> = (): Promise<SweepResult> => Promise.resolve({ fannedOut: 0, attempted: 0 });
	public purgeResult: () => Promise<number> = (): Promise<number> => Promise.resolve(0);

	public sweepOnce(): Promise<SweepResult> {
		this.sweeps += 1;
		return this.sweep();
	}

	public purgeExpired(): Promise<number> {
		return this.purgeResult();
	}
}

function schedulerWith(engine: FakeEngine, registry: SchedulerRegistry = new SchedulerRegistry()): WebhookSweepScheduler {
	return new WebhookSweepScheduler(registry, engine);
}

describe("WebhookSweepScheduler", () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("sweeps on every interval tick once started, and stops (waiting for a sweep in flight) at shutdown", async () => {
		vi.useFakeTimers();
		const registry = new SchedulerRegistry();
		const engine = new FakeEngine();
		const scheduler = schedulerWith(engine, registry);

		scheduler.onModuleInit();
		await vi.advanceTimersByTimeAsync(WEBHOOK_SWEEP_INTERVAL_MS * 2);

		expect(engine.sweeps).toBe(2);
		expect(registry.doesExist("interval", WEBHOOK_SWEEP_SCHEDULER_ID)).toBe(true);
		await scheduler.beforeApplicationShutdown();
		expect(registry.doesExist("interval", WEBHOOK_SWEEP_SCHEDULER_ID)).toBe(false);
	});

	it("shuts down cleanly when it was never started", async () => {
		await expect(schedulerWith(new FakeEngine()).beforeApplicationShutdown()).resolves.toBeUndefined();
	});

	it.each([
		[{ fannedOut: 1, attempted: 0 }, true],
		[{ fannedOut: 0, attempted: 2 }, true],
		[{ fannedOut: 0, attempted: 0 }, false],
	])("answers a sweep's result %j, and notes it in the debug log: %s", async (result: SweepResult, logs: boolean) => {
		const debug = vi.spyOn(Logger.prototype, "debug").mockImplementation((): void => undefined);
		const engine = new FakeEngine();
		engine.sweep = (): Promise<SweepResult> => Promise.resolve(result);

		await expect(schedulerWith(engine).runOnce()).resolves.toEqual(result);
		expect(debug.mock.calls.length > 0).toBe(logs);
	});

	it("never overlaps sweeps: a tick while one runs does nothing", async () => {
		const engine = new FakeEngine();
		let finish: (result: SweepResult) => void = (): void => undefined;
		engine.sweep = (): Promise<SweepResult> =>
			new Promise<SweepResult>((resolve) => {
				finish = resolve;
			});
		const scheduler = schedulerWith(engine);

		const first = scheduler.runOnce();
		await expect(scheduler.runOnce()).resolves.toBeNull();
		finish({ fannedOut: 0, attempted: 0 });

		await expect(first).resolves.toEqual({ fannedOut: 0, attempted: 0 });
		expect(engine.sweeps).toBe(1);
	});

	it("logs a failed sweep and answers null, so the next tick retries", async () => {
		const error = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);
		const engine = new FakeEngine();
		engine.sweep = (): Promise<SweepResult> => Promise.reject(new Error("database unavailable"));
		const scheduler = schedulerWith(engine);

		await expect(scheduler.runOnce()).resolves.toBeNull();
		expect(error.mock.calls).toEqual([[expect.objectContaining({ event: "webhooks.outbound.sweep_failed" })]]);
		engine.sweep = (): Promise<SweepResult> => Promise.resolve({ fannedOut: 0, attempted: 1 });
		await expect(scheduler.runOnce()).resolves.toEqual({ fannedOut: 0, attempted: 1 });
	});

	it.each([
		[4, [[{ event: "webhooks.outbound.purged", purged: 4 }]]],
		[0, []],
	])("purges expired events (%i) and logs only a purge that removed some", async (purged: number, logged: object[]) => {
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		const engine = new FakeEngine();
		engine.purgeResult = (): Promise<number> => Promise.resolve(purged);

		await expect(schedulerWith(engine).purge()).resolves.toBe(purged);
		expect(log.mock.calls).toEqual(logged);
	});

	it("logs a failed purge and answers 0, so tomorrow's run retries", async () => {
		const error = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);
		const engine = new FakeEngine();
		engine.purgeResult = (): Promise<number> => Promise.reject(new Error("database unavailable"));

		await expect(schedulerWith(engine).purge()).resolves.toBe(0);
		expect(error.mock.calls).toEqual([[expect.objectContaining({ event: "webhooks.outbound.retention_failed" })]]);
	});
});
