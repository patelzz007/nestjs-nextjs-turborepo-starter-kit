// The server agent's entry point: load the configuration, then report until stopped (run.ts).
//   OPS_API_URL=… OPS_AGENT_TOKEN=… pnpm --filter @workspace/server-agent start

import { loadAgentEnv } from "./env";
import { SystemInformationMachine } from "./machine";
import { CONSOLE_LOG, fetchTransport, runAgent } from "./run";

runAgent({
	env: loadAgentEnv(),
	machine: new SystemInformationMachine(),
	send: fetchTransport(fetch),
	log: CONSOLE_LOG,
	now: Date.now,
	schedule: (run, delayMs) => {
		const timer = setTimeout(run, delayMs);
		return (): void => {
			clearTimeout(timer);
		};
	},
	onStopSignal: (stop) => {
		process.once("SIGINT", stop);
		process.once("SIGTERM", stop);
	},
});
