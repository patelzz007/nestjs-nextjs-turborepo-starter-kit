import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildProviders, declaredProviders, type BuiltModuleProviders } from "../../../../e2e/support/module-providers";
import { RecordingPrisma } from "../../../../e2e/support/recording-prisma";
import { IDENTITY_SESSIONS, type IdentitySessionsPortFactory } from "../../../platform/application/ports/identity-sessions.port";
import { IdentityModule } from "../identity.module";

const USER = "11111111-1111-4111-8111-111111111111";

describe("IdentityModule's ports for other contexts", () => {
	let built: BuiltModuleProviders;

	beforeAll(async () => {
		built = await buildProviders(declaredProviders(IdentityModule));
	});

	afterAll(async () => {
		await built.moduleRef.close();
	});

	it("binds session revocation to the caller's transaction", async () => {
		const prisma = new RecordingPrisma();
		const sessions = built.moduleRef.get<IdentitySessionsPortFactory<Prisma.TransactionClient>>(IDENTITY_SESSIONS).forTransaction(prisma.client);

		await sessions.revokeAllSessions([USER], { kind: "system", marker: "system:rbac-mutation" });

		expect(prisma.operations()).toEqual(["refreshToken.updateMany", "user.updateMany"]);
	});
});
