import { z } from "zod";
import { describe, expect, it } from "vitest";

import { createHttpContext, testRequest } from "../../../../../../e2e/support/http-execution-context";
import { resolveParameter } from "../../../../../../e2e/support/param-decorator";
import { systemActor } from "../../../../application/actor-context";
import { AuthenticationError } from "../../../../application/errors/app-error";
import { RequestContextService, type RequestContextSeed } from "../../../../infrastructure/context/request-context";
import { CurrentActor } from "../current-actor.decorator";

const SEED: RequestContextSeed = { correlationId: "corr-current-actor", ip: undefined, userAgent: undefined, edgeLocation: undefined };
const ANONYMOUS = systemActor("docs_publishing.record", "cron", null, "stands in for the anonymous actor", null);
const ActorSchema = z.object({ kind: z.string(), reason: z.string() });

/** Resolves `@CurrentActor(options)` inside a request whose bound actor is anonymous. */
function resolveForAnonymousCaller(decorator: ParameterDecorator): z.output<typeof ActorSchema> {
	const requestContext = new RequestContextService();
	return requestContext.run(SEED, () => {
		requestContext.bindActor({ status: "anonymous", actor: ANONYMOUS });
		return resolveParameter(decorator, createHttpContext(testRequest()), ActorSchema);
	});
}

describe("@CurrentActor", () => {
	it("gives an anonymous caller its actor only on a route that allows anonymous callers", () => {
		expect(resolveForAnonymousCaller(CurrentActor({ allowAnonymous: true }))).toEqual({ kind: ANONYMOUS.kind, reason: ANONYMOUS.reason });
		expect(() => resolveForAnonymousCaller(CurrentActor())).toThrow(AuthenticationError);
	});
});
