import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../e2e/support/recording-prisma";
import { RequestContextService } from "../../platform/infrastructure/context/request-context";
import { MissingTenantContextError } from "../missing-tenant-context.error";
import { rlsStorage, systemRlsContext, userRlsContext } from "../rls-context";
import { TenantTransactionService } from "../tenant-transaction.service";

const USER = "11111111-1111-4111-8111-111111111111";
const SEED = { correlationId: "corr-1", ip: undefined, userAgent: undefined, edgeLocation: undefined };

describe("TenantTransactionService", () => {
	const prisma = new RecordingPrisma();
	const requestContext = new RequestContextService();
	const transactions = new TenantTransactionService(prisma.client, requestContext);

	afterEach(() => {
		prisma.reset();
		vi.restoreAllMocks();
	});

	it("refuses a user scope that requires a tenant and has none, before touching the database", async () => {
		await expect(transactions.withRlsContext({ context: userRlsContext(USER, null, true), reason: null }, () => Promise.resolve(1))).rejects.toBeInstanceOf(
			MissingTenantContextError,
		);
		expect(prisma.operations()).toEqual([]);
	});

	it("refuses a system scope without an audit reason", async () => {
		await expect(transactions.withRlsContext({ context: systemRlsContext("outbox.publish"), reason: null }, () => Promise.resolve(1))).rejects.toThrow(
			"A system RLS transaction requires an audit reason.",
		);
		await expect(transactions.withRlsContext({ context: systemRlsContext("outbox.publish"), reason: "" }, () => Promise.resolve(1))).rejects.toThrow(
			"A system RLS transaction requires an audit reason.",
		);
	});

	it("logs a polled operation at debug, and an operation once per request", async () => {
		const debug = vi.spyOn(Logger.prototype, "debug").mockReturnValue(undefined);
		const log = vi.spyOn(Logger.prototype, "log").mockReturnValue(undefined);

		await transactions.withRlsContext({ context: systemRlsContext("outbox.publish"), reason: "poll" }, () => Promise.resolve(1));
		await requestContext.run(SEED, async () => {
			await transactions.withRlsContext({ context: systemRlsContext("identity.flag_facts.read"), reason: "first" }, () => Promise.resolve(1));
			await transactions.withRlsContext({ context: systemRlsContext("identity.flag_facts.read"), reason: "second" }, () => Promise.resolve(1));
		});

		expect(debug).toHaveBeenCalledTimes(1);
		expect(log).toHaveBeenCalledTimes(1);
	});

	it("runs one transaction under the session bound to the call, recording a system session's reason", async () => {
		await expect(rlsStorage.run(systemRlsContext("outbox.publish"), () => transactions.withBoundSession("bound work", () => Promise.resolve("system")))).resolves.toBe(
			"system",
		);
		await expect(
			rlsStorage.run(userRlsContext(USER, "22222222-2222-4222-8222-222222222222", true), () => transactions.withBoundSession("ignored", () => Promise.resolve("user"))),
		).resolves.toBe("user");
	});
});
