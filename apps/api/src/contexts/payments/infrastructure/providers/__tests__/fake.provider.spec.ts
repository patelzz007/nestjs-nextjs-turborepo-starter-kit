import { describe, expect, it } from "vitest";

import { hmacSha256HeaderSignature } from "../../../../webhooks/inbound/public-api";
import { PaymentProviderError } from "../../../domain/errors/payments.errors";
import { FAKE_SIGNATURE_SCHEME, FakePaymentProvider } from "../fake.provider";

const SECRET = "fake-secret";

describe("FakePaymentProvider", () => {
	it("refuses a correctly signed callback that is not a fake payment", async () => {
		const rawBody = Buffer.from(JSON.stringify({ hello: "world" }));
		const headers = { [FAKE_SIGNATURE_SCHEME.header]: hmacSha256HeaderSignature(FAKE_SIGNATURE_SCHEME, SECRET, rawBody) };

		await expect(new FakePaymentProvider(SECRET).readCallback({ rawBody, headers })).resolves.toBeNull();
	});

	it("reports a payment it never opened as a provider error", async () => {
		const provider = new FakePaymentProvider(SECRET);

		await expect(provider.fetchStatus("fake_missing")).rejects.toBeInstanceOf(PaymentProviderError);
		await expect(provider.refund("fake_missing")).rejects.toBeInstanceOf(PaymentProviderError);
	});
});
