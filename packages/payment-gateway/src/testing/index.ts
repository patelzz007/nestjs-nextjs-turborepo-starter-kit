// @kit/payment-gateway/testing — the deterministic fake gateway and the contract every adapter keeps.
export { FAKE_SIGNATURE_SCHEME, FakePaymentGateway, fakeCallbackEnvelope } from "./fake.gateway";
export { CONTRACT_CHECKOUT, verifyGatewayContract, type GatewayContractSubject } from "./gateway-contract";
