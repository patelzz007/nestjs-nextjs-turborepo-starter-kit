import { renderHook } from "@testing-library/react-native";

import { MissingAppRuntimeError, useReadyRuntime } from "../runtime-context";

describe("useReadyRuntime", () => {
	it("refuses a screen rendered outside the root providers, naming where the runtime comes from", async () => {
		jest.spyOn(console, "error").mockImplementation((): void => undefined);

		await expect(renderHook(() => useReadyRuntime())).rejects.toThrow(MissingAppRuntimeError);
		await expect(renderHook(() => useReadyRuntime())).rejects.toThrow("The app runtime is missing — render inside the root layout's providers (src/app/_layout.tsx)");
	});
});
