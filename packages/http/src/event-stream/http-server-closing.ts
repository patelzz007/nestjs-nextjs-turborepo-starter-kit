import { Injectable } from "@nestjs/common";
import { ReplaySubject, type Observable } from "rxjs";

/**
 * Signals that the HTTP server has started closing (Fastify's `preClose`). It emits once, and a stream that
 * subscribes after that sees it at once, so an event stream can never outlive the server.
 *
 * **How to use:** inject it; `stream.pipe(takeUntil(serverClosing.closing))`; the bootstrap calls `begin()`.
 * **Where to use:** anything long-lived tied to a request (event streams).
 * **Design:** Observer (a replayed one-shot signal: late subscribers are not missed).
 */
@Injectable()
export class HttpServerClosing {
	private readonly _signal: ReplaySubject<void> = new ReplaySubject<void>(1);

	/**
	 * Emits once, when the server starts closing.
	 *
	 * **How to use:** `takeUntil(serverClosing.closing)`.
	 * **Where to use:** event-stream pipelines.
	 * **Design:** read-only observable view (subscribers cannot emit).
	 */
	public get closing(): Observable<void> {
		return this._signal.asObservable();
	}

	/**
	 * Called by the server's `preClose` hook; a second call changes nothing.
	 *
	 * **How to use:** `fastify.addHook("preClose", () => app.get(HttpServerClosing).begin())`.
	 * **Where to use:** the bootstrap only.
	 * **Design:** idempotent trigger (a completed subject ignores further values).
	 */
	public begin(): void {
		this._signal.next();
		this._signal.complete();
	}
}
