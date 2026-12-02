import { API_DEPRECATED_VERSIONS, API_VERSION, API_VERSION_PREFIX, API_VERSIONS, ApiVersionManifestSchema, epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { buildVersionManifest, VersionController } from "../version.controller";

describe("VersionController", () => {
	it("answers the version manifest the client transport negotiates with", () => {
		const manifest = ApiVersionManifestSchema.parse(new VersionController().getVersion());

		expect(manifest).toMatchObject({ current: API_VERSION, default: API_VERSION, prefix: API_VERSION_PREFIX });
		expect(manifest.supported.map((entry) => entry.version)).toEqual([...API_VERSIONS]);
	});

	it("adds the sunset date to exactly the deprecated version once a major is retired", () => {
		const sunsetAt = epochMs(Date.parse("2027-06-30T00:00:00Z"));
		const manifest = buildVersionManifest([{ version: API_VERSION, sunsetAt }]);

		expect(manifest.supported.filter((entry) => "sunsetAt" in entry)).toEqual([{ version: API_VERSION, sunsetAt }]);
		expect(manifest.supported).toHaveLength(API_VERSIONS.length);
	});

	it("gives a deprecated version its sunset date, and a current one none", () => {
		const supported = new VersionController().getVersion().supported;

		for (const entry of supported) {
			const deprecated = API_DEPRECATED_VERSIONS.find((candidate) => candidate.version === entry.version);
			expect(entry).toEqual(deprecated === undefined ? { version: entry.version } : { version: entry.version, sunsetAt: deprecated.sunsetAt });
		}
	});
});
