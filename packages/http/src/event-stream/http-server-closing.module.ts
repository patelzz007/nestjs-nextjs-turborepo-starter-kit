import { Global, Module } from "@nestjs/common";

import { HttpServerClosing } from "./http-server-closing";

/**
 * Provides the one {@link HttpServerClosing} signal application-wide (the bootstrap's `preClose` hook calls `begin`).
 *
 * **How to use:** `imports: [HttpServerClosingModule]` in the root module; `app.get(HttpServerClosing).begin()` in `preClose`.
 * **Where to use:** the API's root module, once.
 * **Design:** global NestJS module (one shared signal; no per-module copies).
 */
@Global()
@Module({
	providers: [HttpServerClosing],
	exports: [HttpServerClosing],
})
export class HttpServerClosingModule {}
