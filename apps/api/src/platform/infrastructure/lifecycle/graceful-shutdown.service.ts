import { Inject, Injectable, type OnApplicationShutdown } from "@nestjs/common";

import { LogService } from "@kit/logging";

/** Logs when Nest begins tearing down modules during graceful shutdown. */
@Injectable()
export class GracefulShutdownService implements OnApplicationShutdown {
	public constructor(@Inject(LogService) private readonly logService: Pick<LogService, "info">) {}

	public onApplicationShutdown(signal?: string): void {
		this.logService.info(`Nest shutdown hooks running${signal === undefined ? "" : ` (${signal})`}…`);
	}
}
