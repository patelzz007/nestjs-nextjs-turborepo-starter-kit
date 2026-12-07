import { IncomingMessage } from "node:http";
import { Socket } from "node:net";

import { describe, expect, it } from "vitest";

import { DeviceTypeSchema, IpAddressScopeSchema } from "../../contracts/index";
import { MAX_USER_AGENT_LENGTH, readUserAgent, readUserAgentHeader } from "../index";

describe("readUserAgentHeader", () => {
	it("reads the header, bounded, and is undefined without one", () => {
		expect(readUserAgentHeader({ "user-agent": "curl/8.0" })).toBe("curl/8.0");
		expect(readUserAgentHeader({ "user-agent": "x".repeat(MAX_USER_AGENT_LENGTH + 1) })?.length).toBe(MAX_USER_AGENT_LENGTH);
		expect(readUserAgentHeader({})).toBeUndefined();
	});
});

describe("readUserAgent", () => {
	it("reads a Node request's header", () => {
		const request = new IncomingMessage(new Socket());
		request.headers["user-agent"] = "Mozilla/5.0";

		expect(readUserAgent(request)).toBe("Mozilla/5.0");
	});
});

describe("the request-info contracts", () => {
	it("name every address class and device type", () => {
		expect(IpAddressScopeSchema.options).toContain("DOCUMENTATION");
		expect(DeviceTypeSchema.options).toEqual(["DESKTOP", "MOBILE", "TABLET", "BOT", "UNKNOWN"]);
	});
});
