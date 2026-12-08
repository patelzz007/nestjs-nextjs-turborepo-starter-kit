import { describe, expect, it } from "vitest";

import { ConflictError, NotFoundError } from "@kit/core";

import { ConcurrentModificationError, ResourceNotFoundError } from "../persistence.errors";

describe("persistence errors", () => {
	it("answers a missing row as a NotFoundError that echoes the id the caller asked for", () => {
		const error = new ResourceNotFoundError("row-1");

		expect(error).toBeInstanceOf(NotFoundError);
		expect(error.resourceId).toBe("row-1");
		expect(error.message).toBe("The requested resource was not found.");
	});

	it("answers a stale optimistic-lock update as a ConflictError telling the client to reload", () => {
		const error = new ConcurrentModificationError("row-1");

		expect(error).toBeInstanceOf(ConflictError);
		expect(error.resourceId).toBe("row-1");
		expect(error.message).toBe("The resource was changed by another request. Reload it and try again.");
	});
});
