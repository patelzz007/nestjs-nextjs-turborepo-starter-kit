import { renderHook } from "@testing-library/react-native";

import { MissingApiClientError, useApiClient } from "../api-context";

describe("useApiClient", () => {
	it("refuses a screen rendered outside the root providers, naming where the client comes from", async () => {
		jest.spyOn(console, "error").mockImplementation((): void => undefined);

		await expect(renderHook(() => useApiClient())).rejects.toThrow(MissingApiClientError);
		await expect(renderHook(() => useApiClient())).rejects.toThrow("The API client is missing — render inside ApiClientProvider (src/app/_layout.tsx)");
	});
});
