import { Readable, Writable } from "node:stream";

import { epochMs } from "@workspace/shared";
import { afterEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../e2e/support/test-api-env";
import { DeviceSessionsRevoked } from "../domain/events/identity.events";
import {
	BootstrapSendsNoEmailError,
	NoAfterCommitSubscribers,
	NoBootstrapEmails,
	connectWithApiConfig,
	runSuperAdminBootstrap,
	type BootstrapConnection,
} from "../superadmin-bootstrap.composition";

const PASSWORD = "Corr3ct-Horse-Battery!";
const ARGV = ["--email", "root@acme.test", "--full-name", "Root Admin", "--password-stdin"];
const SUPER_ADMIN_ROLE = {
	id: "33333333-3333-4333-8333-333333333333",
	name: "SuperAdmin",
	description: null,
	isActive: true,
	isSystem: true,
	isDeleted: false,
	deletedAt: null,
	createdAt: BigInt(0),
	updatedAt: BigInt(0),
};

/** A stderr that keeps nothing (the stdin reader never writes to it). */
function silentStderr(): Writable {
	return new Writable({
		write(_chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error | null) => void): void {
			done();
		},
	});
}

describe("runSuperAdminBootstrap", () => {
	const prisma = new RecordingPrisma();
	const connection = (): BootstrapConnection => ({ config: createTestTypedConfig(), prisma: prisma.client });

	afterEach(() => {
		prisma.reset();
	});

	it("prints the usage without connecting", async () => {
		const lines: string[] = [];

		await expect(
			runSuperAdminBootstrap(["--help"], { stdin: Readable.from([]), stderr: silentStderr() }, (line: string): void => void lines.push(line), connection),
		).resolves.toBe(0);

		expect(prisma.operations()).toEqual([]);
		expect(lines.join("\n")).toContain("Usage:");
	});

	it("creates the first SuperAdmin in one transaction with the application's own collaborators, then closes the connection", async () => {
		prisma
			.answer("user.count", 0, 0)
			.answer("signupReferralCode.createMany", { count: 1 })
			.answer("role.findFirst", SUPER_ADMIN_ROLE)
			.answer("user.findFirst", { id: "user", isSuperAdmin: true })
			.answer("userRole.findMany", [])
			.answer("userPermission.findMany", []);
		const lines: string[] = [];

		const exitCode = await runSuperAdminBootstrap(
			ARGV,
			{ stdin: Readable.from([`${PASSWORD}\n`]), stderr: silentStderr() },
			(line: string): void => void lines.push(line),
			connection,
		);

		expect(lines.join("\n")).toContain("root@acme.test");
		expect(exitCode).toBe(0);
		expect(prisma.operations()).toContain("user.create");
		expect(prisma.operations()).toContain("$disconnect");
	});
});

describe("the bootstrap's own collaborators", () => {
	it("refuses to build email machinery", () => {
		expect(() => new NoBootstrapEmails().create()).toThrow(BootstrapSendsNoEmailError);
	});

	it("publishes to no in-process subscriber (a command-line process has none)", async () => {
		await expect(new NoAfterCommitSubscribers().publish(new DeviceSessionsRevoked(["user-1"], "account_erasure", epochMs(0)))).resolves.toBeUndefined();
	});

	it("connects with the API's configuration lazily (no query until the first one)", async () => {
		const { config, prisma } = connectWithApiConfig();

		expect(config.auth.bcryptSaltRounds).toBeGreaterThan(0);
		await prisma.$disconnect();
	});
});
