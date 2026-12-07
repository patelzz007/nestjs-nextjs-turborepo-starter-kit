import { describe, expect, it } from "vitest";

import { AsyncLocalCorrelationScope, currentWorkCorrelationId, type RequestCorrelationSource } from "../work-correlation";

/** A request source answering `id` (or nothing, outside a request). */
function requestSource(id: string | undefined): RequestCorrelationSource {
	return { correlationId: (): string | undefined => id };
}

describe("AsyncLocalCorrelationScope", () => {
	it("reuses the request's correlation id inside a request, opening nothing", async () => {
		const scope = new AsyncLocalCorrelationScope(requestSource("corr-request"));

		await expect(scope.run((id: string): Promise<readonly (string | undefined)[]> => Promise.resolve([id, currentWorkCorrelationId()]))).resolves.toEqual([
			"corr-request",
			undefined,
		]);
	});

	it("opens a fresh id for background work, which nested work reuses, and closes it afterwards", async () => {
		const scope = new AsyncLocalCorrelationScope(requestSource(undefined));

		const [outer, inner, current] = await scope.run(async (outerId: string): Promise<readonly (string | undefined)[]> => {
			const innerId = await scope.run((id: string): Promise<string> => Promise.resolve(id));
			return [outerId, innerId, currentWorkCorrelationId()];
		});

		expect(outer).toMatch(/\S/u);
		expect(inner).toBe(outer);
		expect(current).toBe(outer);
		expect(currentWorkCorrelationId()).toBeUndefined();
	});
});
