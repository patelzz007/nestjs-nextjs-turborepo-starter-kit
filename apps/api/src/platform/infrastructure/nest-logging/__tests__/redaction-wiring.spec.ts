import { Writable } from "node:stream";

import { buildPinoRedactPaths, REDACTED } from "@kit/audit";
import Fastify from "fastify";
import { describe, expect, expectTypeOf, it } from "vitest";

import { RequestContextService, type RequestLogFields } from "../../context/request-context";

// The redaction rules are @kit/audit's (tested there). This covers how the API wires them: into Fastify's pino
// logger, and the request fields every log line carries.

describe("the tenant in logs (tenant isolation plan D.4, ADR 069)", () => {
	it("puts the tenant id, never its slug, on a request's log lines: the id is enough and never changes", () => {
		expectTypeOf<keyof RequestLogFields>().toEqualTypeOf<"correlationId" | "userId" | "impersonatorId" | "tenantId">();
		const requestContext = new RequestContextService();
		const fields = requestContext.run({ correlationId: "c-1", ip: undefined, userAgent: undefined, edgeLocation: undefined }, () => {
			requestContext.bindTenant({ tenantId: "t-1", locationId: "l-1" });
			return requestContext.logFields();
		});
		expect(fields).toStrictEqual({ correlationId: "c-1", tenantId: "t-1" });
	});
});

describe("Fastify's pino logger with the redaction paths", () => {
	it("accepts the paths and redacts real log lines", () => {
		const lines: string[] = [];
		const stream = new Writable({
			write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void): void {
				lines.push(chunk.toString());
				callback();
			},
		});
		const server = Fastify({ logger: { level: "info", redact: { paths: buildPinoRedactPaths(), censor: REDACTED }, stream } });

		server.log.info({ password: "p0", body: { refreshToken: "r1", nested: { apiKey: "k2", keep: "ok" } }, "set-cookie": "sid=1" }, "login");

		const output: string = lines.join("");
		expect(output).not.toContain("p0");
		expect(output).not.toContain("r1");
		expect(output).not.toContain("k2");
		expect(output).not.toContain("sid=1");
		expect(output).toContain('"keep":"ok"');
	});
});
