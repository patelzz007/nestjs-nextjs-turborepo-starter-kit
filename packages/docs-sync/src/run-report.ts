import { apiPath, DOCS_SYNC_REPORT_PATH, type DocsSyncRunReport } from "@workspace/shared";

import type { HttpFetch } from "./locked-download.ts";

/** Tells the platform how a run went, so the Operations console shows it (ADR 084). */

export interface ReportTarget {
	/** The API's origin, without a path. */
	readonly apiUrl: string;
	readonly token: string;
	readonly fetch: HttpFetch;
}

const REPORT_TIMEOUT_MS = 15_000;

/**
 * The API refused a report. The sync itself already finished, so the caller decides what this means.
 *
 * **How to use:** thrown by {@link sendRunReport}.
 * **Where to use:** the sync CLI's error handling.
 * **Design:** a named error carrying only the HTTP status (no token, no body).
 */
export class RunReportRefusedError extends Error {
	/**
	 * @param status the API's HTTP status
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** a message safe to log.
	 */
	public constructor(status: number) {
		super(`The API refused the sync report with ${String(status)}`);
		this.name = "RunReportRefusedError";
	}
}

/**
 * A report with what is only known once the pull request exists.
 *
 * **How to use:** `withPublicationFacts(report, { pullRequestUrl, commitSha })`.
 * **Where to use:** the publish step, before {@link sendRunReport}.
 * **Design:** pure, immutable update.
 */
export function withPublicationFacts(report: DocsSyncRunReport, facts: Pick<DocsSyncRunReport, "pullRequestUrl" | "commitSha">): DocsSyncRunReport {
	return { ...report, ...facts };
}

/**
 * Posts a run's report to the API (bearer token, 15 s timeout); throws {@link RunReportRefusedError} on a non-2xx.
 *
 * **How to use:** `await sendRunReport(report, { apiUrl, token, fetch })`.
 * **Where to use:** the sync CLI, after a run.
 * **Design:** the HTTP client is injected (DIP), so tests never hit the network.
 */
export async function sendRunReport(report: DocsSyncRunReport, target: ReportTarget): Promise<void> {
	const response = await target.fetch(new URL(apiPath(DOCS_SYNC_REPORT_PATH), target.apiUrl), {
		method: "POST",
		headers: { Authorization: `Bearer ${target.token}`, "Content-Type": "application/json" },
		body: JSON.stringify(report),
		signal: AbortSignal.timeout(REPORT_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new RunReportRefusedError(response.status);
	}
}
