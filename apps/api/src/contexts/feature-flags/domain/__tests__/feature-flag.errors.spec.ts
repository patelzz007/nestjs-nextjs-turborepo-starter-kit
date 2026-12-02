import { describe, expect, it } from "vitest";

import {
	ExperimentKeyTakenError,
	ExperimentNotFoundError,
	FeatureUnavailableError,
	FlagRevisionNotFoundError,
	FlagRevisionNotPendingError,
} from "../errors/feature-flag.errors";

const REVISION = 3;

describe("feature-flag domain errors", () => {
	it("each names itself, carries its code, and keeps the key, revision or experiment it refused", () => {
		const cases = [
			{ error: new FeatureUnavailableError("beta.search"), code: "FEATURE_UNAVAILABLE", message: "This feature isn't available right now.", details: { key: "beta.search" } },
			{
				error: new FlagRevisionNotFoundError("beta.search", REVISION),
				code: "FEATURE_FLAG_REVISION_NOT_FOUND",
				message: "That revision was not found.",
				details: { key: "beta.search", revision: REVISION },
			},
			{
				error: new FlagRevisionNotPendingError("beta.search", REVISION),
				code: "FEATURE_FLAG_REVISION_NOT_PENDING",
				message: "That revision isn't waiting for a decision any more.",
				details: { key: "beta.search", revision: REVISION },
			},
			{ error: new ExperimentNotFoundError("exp-1"), code: "EXPERIMENT_NOT_FOUND", message: "That experiment was not found.", details: { experimentId: "exp-1" } },
			{
				error: new ExperimentKeyTakenError("checkout-copy"),
				code: "EXPERIMENT_KEY_TAKEN",
				message: "An experiment with that key already exists.",
				details: { key: "checkout-copy" },
			},
		];

		for (const { error, code, message, details } of cases) {
			expect(error.name).toBe(error.constructor.name);
			expect(error.code).toBe(code);
			expect(error.message).toBe(message);
			expect(error.details).toStrictEqual(details);
		}
	});
});
