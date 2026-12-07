// @kit/chip — CHIP Collect and CHIP Send in Effect, with Promise façades (decision E1) and a PaymentGatewayPort adapter
// (ADR 020). Programs: `ChipCollectApi`, `ChipSendApi`; Promise faces: `ChipClient`, `ChipSendClient`; port adapter:
// `ChipPaymentGateway`; signatures: RSA-SHA256 (Collect) and RSA-SHA512 (Send). No test makes a network call (E8).
export { ChipClient, ChipSendClient } from "./chip-clients";
export { ChipCollectApi, type ChipProgram } from "./chip-collect-api";
export {
	CHIP_COLLECT_BASE_URL,
	CHIP_SEND_BASE_URLS,
	chipCollectEndpoint,
	ChipOptionsSchema,
	chipSendEndpoint,
	ChipSendOptionsSchema,
	chipSendSignatureHeaders,
	type ChipOptions,
	type ChipOptionsInput,
	type ChipSendOptions,
	type ChipSendOptionsInput,
	type EpochMsClock,
} from "./chip-options";
export * from "./chip-schemas";
export { ChipSendApi, type ChipSendProgram, type ChipSendSuccess } from "./chip-send-api";
export { CHIP_SIGNATURE_HEADER, chipCallbackEnvelope, chipCollectVerifier, chipSendVerifier, chipStatusOf } from "./chip-webhooks";
export { ChipPaymentGateway } from "./chip.gateway";
