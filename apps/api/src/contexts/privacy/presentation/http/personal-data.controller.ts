// ============================================
// privacy/presentation/http/personal-data.controller.ts — "Download my data" (ADR 077)
// ============================================
import { Get, Req, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { apiContract } from "@workspace/shared";
import type { FastifyReply, FastifyRequest } from "fastify";

import { ApiController } from "../../../../platform/presentation/http/versioning/api-controller.decorator";
import type { ActorContext } from "../../../../platform/application/actor-context";
import { CurrentActor } from "../../../../platform/presentation/http/security/current-actor.decorator";
import { RATE_LIMIT_POLICY, RateLimit } from "../../../../platform/presentation/http/security/throttling/rate-limit.decorator";
import { ZodFileResponse } from "@kit/http";
import { PersonalDataExportService, type PersonalDataExport } from "../../application/services/personal-data-export.service";

/** `attachment` with the (ASCII) name, plus the RFC 6266 / 5987 `filename*` form clients prefer. */
function attachmentDisposition(fileName: string): string {
	return `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/**
 * "Download my data" over HTTP: the route's rate limit and contract, then {@link PersonalDataExportService}, then the
 * ZIP streamed back with headers that keep it out of every cache.
 *
 * Principles: single responsibility (HTTP only — the export is the service's); dependency inversion (it depends on
 * the application service, never on persistence).
 */
@ApiTags("Privacy")
@ApiController("/me")
export class PersonalDataController {
	/**
	 * @param exports - Assembles the person's data.
	 */
	public constructor(private readonly exports: PersonalDataExportService) {}

	@Get("data-export")
	@RateLimit(RATE_LIMIT_POLICY.personalDataExport)
	@ApiOperation({ summary: "Download everything the platform holds about you, as one ZIP (once a day; never while impersonating)" })
	@ZodFileResponse(apiContract.privacy.dataExport.response, { description: "The ZIP: manifest.json and one JSON file per section (Content-Disposition: attachment)" })
	public async dataExport(@CurrentActor() actor: ActorContext, @Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
		const download: PersonalDataExport = await this.exports.exportFor(actor, request);
		await reply
			.header("Content-Type", download.contentType)
			.header("Content-Disposition", attachmentDisposition(download.fileName))
			.header("Cache-Control", "private, no-store, max-age=0")
			.header("Pragma", "no-cache")
			.header("X-Content-Type-Options", "nosniff")
			.send(download.body);
	}
}
