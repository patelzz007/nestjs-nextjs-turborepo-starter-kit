import { createHash, randomUUID } from "node:crypto";
import { PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";

import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { API_VERSION_PREFIX, CreateFileUploadUrlResponseSchema, FileDetailResponseSchema } from "@workspace/shared";
import { Pool } from "pg";
import { z } from "zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getApiConfig } from "../src/config/api-config";
import { createE2eApp, login, mutationHeaders, parseSuccessEnvelope, uniqueClientIp, type InjectResponse, type LoginResult } from "./e2e-helpers";
import { AVATAR_PNG_BYTES } from "./support/avatar-png-fixture";

// The app exactly as configured for e2e: local driver, MALWARE_SCANNER=none
// (e2e/setup-env.ts → TEST_E2E_STORAGE). No scanner exists, so a file must
// become usable but be recorded NOT_SCANNED — never CLEAN.

const DATABASE_URL: string = getApiConfig().database.url;
const FILES = `${API_VERSION_PREFIX}/files`;
const ADMIN_EMAIL = PLATFORM_ACCOUNTS.admin.email;
const ADMIN_PASSWORD = PLATFORM_ACCOUNTS.admin.password;
const POLL_ATTEMPTS = 100;
const POLL_INTERVAL_MS = 100;
/** The avatar uploaded throughout: a real square image, so it passes the avatar's pixel rules at `complete`. */
const PNG_BYTES: Buffer = AVATAR_PNG_BYTES;
const TicketSchema = CreateFileUploadUrlResponseSchema.extend({ fields: z.object({ key: z.string(), token: z.string() }).strict() });

describe("File lifecycle with MALWARE_SCANNER=none (e2e)", () => {
	let app: NestFastifyApplication;
	let pool: Pool;
	let session: LoginResult;
	let adminId: string;

	async function send(options: {
		method: "GET" | "POST";
		url: string;
		headers?: Record<string, string>;
		payload?: Buffer | Record<string, string | number>;
	}): Promise<InjectResponse> {
		return app.inject({ ...options, headers: { ...options.headers, "x-forwarded-for": uniqueClientIp() } });
	}

	function cookie(): string {
		return `accessToken=${session.accessToken}; refreshToken=${session.refreshToken}`;
	}

	beforeAll(async () => {
		app = await createE2eApp();
		pool = new Pool({ connectionString: DATABASE_URL });
		session = await login(app, ADMIN_EMAIL, ADMIN_PASSWORD);
		const result = await pool.query<{ id: string }>('SELECT id FROM public."User" WHERE email = $1', [ADMIN_EMAIL]);
		adminId = z.string().parse(result.rows.at(0)?.id);
	});

	afterAll(async () => {
		await pool.end();
		await app.close();
	});

	it("an upload becomes READY with scanStatus NOT_SCANNED", async () => {
		const checksum = createHash("sha256").update(PNG_BYTES).digest("hex");
		const ticketResponse = await send({
			method: "POST",
			url: `${FILES}/upload-url`,
			headers: mutationHeaders({ cookie: cookie() }),
			payload: { category: "USER_AVATAR", userId: adminId, fileName: "avatar.png", mimeType: "image/png", sizeBytes: PNG_BYTES.length, checksumSha256: checksum },
		});
		const ticket = TicketSchema.parse(parseSuccessEnvelope(ticketResponse, CreateFileUploadUrlResponseSchema).data);

		const boundary = `----unscanned-${randomUUID()}`;
		const body = Buffer.concat([
			...Object.entries(ticket.fields).map(([name, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)),
			Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="avatar.png"\r\nContent-Type: image/png\r\n\r\n`),
			PNG_BYTES,
			Buffer.from(`\r\n--${boundary}--\r\n`),
		]);
		const upload = await send({
			method: "POST",
			url: new URL(ticket.uploadUrl).pathname,
			headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
			payload: body,
		});
		expect(upload.statusCode, upload.body).toBe(201);

		const completed = await send({
			method: "POST",
			url: `${FILES}/${ticket.fileId}/complete`,
			headers: mutationHeaders({ cookie: cookie() }),
			payload: { checksumSha256: checksum },
		});
		expect(completed.statusCode, completed.body).toBe(201);

		let file = parseSuccessEnvelope(completed, z.object({ file: FileDetailResponseSchema.shape.file })).data.file;
		for (let attempt = 0; attempt < POLL_ATTEMPTS && file.status === "SCANNING"; attempt += 1) {
			await new Promise<void>((resolve: () => void): void => {
				setTimeout(resolve, POLL_INTERVAL_MS);
			});
			file = parseSuccessEnvelope(await send({ method: "GET", url: `${FILES}/${ticket.fileId}`, headers: { cookie: cookie() } }), FileDetailResponseSchema).data.file;
		}

		expect(file.status).toBe("READY");
		expect(file.scanStatus).toBe("NOT_SCANNED");
	});
});
