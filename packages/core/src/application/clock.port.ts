import type { EpochMs } from "../contracts/epoch-ms";

export interface Clock {
	now(): EpochMs;
}

export const CLOCK = Symbol("CLOCK");
