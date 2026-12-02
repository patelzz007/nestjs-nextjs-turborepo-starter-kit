import { render } from "@testing-library/react-native";
import * as React from "react";
import { TurboModuleRegistry, View, type ViewInstance } from "react-native";

import { loadViewShotModule, snapshotView, VIEW_SHOT_NATIVE_MODULE, type ViewShotNativeModule, type ViewShotOptions } from "../view-snapshot";

const OPTIONS: ViewShotOptions = { format: "jpg", quality: 0.9, result: "tmpfile", snapshotContentContainer: false, handleGLSurfaceViewOnAndroid: false };

function fakeModule(): ViewShotNativeModule & { readonly calls: [number, ViewShotOptions][] } {
	const calls: [number, ViewShotOptions][] = [];
	return {
		calls,
		getConstants: (): object => ({}),
		captureRef: (viewTag: number, options: ViewShotOptions): Promise<string> => {
			calls.push([viewTag, options]);
			return Promise.resolve("file:///cache/shot.jpg");
		},
		releaseCapture: jest.fn(),
	};
}

describe("view snapshot", () => {
	it("photographs a view on screen by its native tag, with the options given", async () => {
		const ref = React.createRef<ViewInstance>();
		await render(<View ref={ref} collapsable={false} />);
		const module = fakeModule();
		const view = ref.current;
		if (view === null) {
			throw new Error("The view did not mount");
		}
		await expect(snapshotView(module, view, OPTIONS)).resolves.toBe("file:///cache/shot.jpg");
		expect(module.calls.map(([, options]) => options)).toEqual([OPTIONS]);
	});

	it("refuses a view that is no longer on screen, never asking the native side for it", async () => {
		const ref = React.createRef<ViewInstance>();
		const { unmount } = await render(<View ref={ref} collapsable={false} />);
		const view = ref.current;
		if (view === null) {
			throw new Error("The view did not mount");
		}
		await unmount();
		const module = fakeModule();

		await expect(snapshotView(module, view, OPTIONS)).rejects.toThrow("The view is not on screen");
		expect(module.calls).toHaveLength(0);
	});

	it("finds the native module the build registers", () => {
		expect(loadViewShotModule()).toBe(TurboModuleRegistry.get(VIEW_SHOT_NATIVE_MODULE));
	});

	it("reads a build without the module (the registry answers undefined or null) as none", () => {
		const get = jest.spyOn(TurboModuleRegistry, "get").mockReturnValueOnce(undefined).mockReturnValueOnce(null);

		expect(loadViewShotModule()).toBeNull();
		expect(loadViewShotModule()).toBeNull();
		expect(get).toHaveBeenCalledWith(VIEW_SHOT_NATIVE_MODULE);
	});
});
