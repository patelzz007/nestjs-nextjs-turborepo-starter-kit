import { describe, expect, it } from "vitest";

import { NoCdnCacheInvalidator } from "../no-cdn-cache-invalidator";

describe("NoCdnCacheInvalidator", () => {
	it("has nothing to purge for a withdrawal without cached keys", async () => {
		await expect(new NoCdnCacheInvalidator().invalidate({ objectKeys: [], reference: "withdraw-1" })).resolves.toBeUndefined();
	});

	it("fails loudly when asked to purge keys, since no CDN is wired", async () => {
		await expect(new NoCdnCacheInvalidator().invalidate({ objectKeys: ["a.png", "b.png"], reference: "withdraw-2" })).rejects.toThrow(
			"No CDN is configured for this storage provider; cannot invalidate 2 key(s) (withdraw-2)",
		);
	});
});
