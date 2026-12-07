import "reflect-metadata";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";

import { SKIP_ENVELOPE, SkipEnvelope } from "../skip-envelope.decorator";

describe("SkipEnvelope", () => {
	it("marks the handler so the envelope interceptor passes its result through, and only that handler", () => {
		const reflector = new Reflector();
		const download = (): string => "raw";
		const wrapped = (): string => "wrapped";

		SkipEnvelope()({}, "download", { value: download });

		expect(reflector.get<boolean | undefined>(SKIP_ENVELOPE, download)).toBe(true);
		expect(reflector.get<boolean | undefined>(SKIP_ENVELOPE, wrapped)).toBeUndefined();
		expect([download(), wrapped()]).toEqual(["raw", "wrapped"]);
	});
});
