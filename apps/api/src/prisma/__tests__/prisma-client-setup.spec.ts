import { Logger } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

import { DATABASE_CONNECT_TIMEOUT_MS } from "../database-pool.constants";
import { closePrismaConnections, databasePoolBudget, logPrismaError, logPrismaQuery, PRISMA_TRANSACTION_DEFAULTS, prismaLogSubscriptions } from "../prisma-client-setup";

describe("Prisma log event forwarding", () => {
	it("logs an error event with its target, and a query event with its duration", () => {
		const logger = new Logger("test");
		const error = vi.spyOn(logger, "error").mockReturnValue(undefined);
		const debug = vi.spyOn(logger, "debug").mockReturnValue(undefined);

		logPrismaError(logger)({ message: "connection reset", target: "pg.query" });
		logPrismaQuery(logger)({ query: "SELECT 1", duration: 3 });

		expect(error).toHaveBeenCalledWith("Prisma error: connection reset (target: pg.query)");
		expect(debug).toHaveBeenCalledWith("Query: SELECT 1 (3ms)");
	});
});

/** Prisma's own `maxWait` when a client sets none. */
const PRISMA_DEFAULT_MAX_WAIT_MS = 2_000;

describe("databasePoolBudget", () => {
	it("never lets one replica hold more than DB_POOL_MAX connections across both pools", () => {
		for (const total of [2, 3, 9, 10, 25, 100]) {
			const budget = databasePoolBudget(total);
			expect(budget.request + budget.system).toBe(total);
			expect(budget.request).toBeGreaterThanOrEqual(1);
			expect(budget.system).toBeGreaterThanOrEqual(1);
		}
	});

	it("gives the system pool one connection, and a second from a budget of ten", () => {
		expect(databasePoolBudget(9)).toEqual({ request: 8, system: 1 });
		expect(databasePoolBudget(10)).toEqual({ request: 8, system: 2 });
	});
});

describe("PRISMA_TRANSACTION_DEFAULTS", () => {
	it("lets a transaction wait to start exactly as long as the pool's own checkout, not Prisma's shorter default", () => {
		expect(PRISMA_TRANSACTION_DEFAULTS.maxWait).toBe(DATABASE_CONNECT_TIMEOUT_MS);
		expect(PRISMA_TRANSACTION_DEFAULTS.maxWait).toBeGreaterThan(PRISMA_DEFAULT_MAX_WAIT_MS);
	});
});

describe("prismaLogSubscriptions", () => {
	it("subscribes to query events always, and to info / warn / error only at debug level", () => {
		expect(prismaLogSubscriptions(false)).toEqual([{ emit: "event", level: "query" }]);
		expect(prismaLogSubscriptions(true).map((subscription) => subscription.level)).toEqual(["query", "info", "warn", "error"]);
	});
});

describe("closePrismaConnections", () => {
	it("disconnects Prisma before ending its pool, logging around both", async () => {
		const steps: string[] = [];
		const logger = new Logger("test");
		logger.log = (message: string): void => {
			steps.push(`log:${message}`);
		};

		await closePrismaConnections(
			{ $disconnect: (): Promise<void> => Promise.resolve(void steps.push("disconnect")) },
			{ end: (): Promise<void> => Promise.resolve(void steps.push("end")) },
			logger,
			{ closing: "closing", closed: "closed" },
		);

		expect(steps).toEqual(["log:closing", "disconnect", "end", "log:closed"]);
	});
});
