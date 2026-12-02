// The scanner's less-travelled paths: before the permission is known, without a test id or an engine, a camera that
// reports ready twice, a gallery photo still being picked, a photo with no code under the permission request, and
// the lock under Reduce Motion.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as React from "react";
import type * as Reanimated from "react-native-reanimated";
import { SafeAreaProvider, type Metrics } from "react-native-safe-area-context";

import * as mockExpoCamera from "../../../test/expo-camera-mock";
import type { GalleryScanDevice } from "../../lib/qr-gallery-scan";
import { DEFAULT_QR_SCANNER_LABELS, QrScanFromGalleryButton, QrScanner } from "../qr-scanner";

let mockReducedMotion = false;

jest.mock("expo-camera", () => mockExpoCamera);
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("react-native-reanimated", () => ({
	...jest.requireActual<typeof Reanimated>("react-native-reanimated"),
	__esModule: true,
	useReducedMotion: (): boolean => mockReducedMotion,
}));

const { cameraPermission, latestCameraProps, permissionOf, scannedBarcode } = mockExpoCamera;
const PHONE_METRICS: Metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, right: 0, bottom: 34, left: 0 } };

function onPhone(scanner: React.JSX.Element): React.JSX.Element {
	return <SafeAreaProvider initialMetrics={PHONE_METRICS}>{scanner}</SafeAreaProvider>;
}

/** A photo library whose one photo holds no code. */
const NO_CODE_LIBRARY: GalleryScanDevice = {
	pickImage: () =>
		Promise.resolve({
			canceled: false,
			assets: [
				{
					uri: "file:///photo.jpg",
					width: 1,
					height: 1,
					type: "image",
					fileName: null,
					fileSize: 1,
					mimeType: "image/jpeg",
					assetId: null,
					base64: null,
					exif: null,
					duration: null,
				},
			],
		}),
	decode: () => Promise.resolve([]),
};

afterEach(() => {
	cameraPermission.current = null;
	latestCameraProps.current = null;
	mockReducedMotion = false;
});

describe("QrScanner edges", () => {
	it("draws no permission request before the permission is known, choosing the device's engine itself", async () => {
		await render(onPhone(<QrScanner visible onScan={jest.fn()} onClose={jest.fn()} />));

		expect(screen.queryByText(DEFAULT_QR_SCANNER_LABELS.permissionTitle)).toBeNull();
		expect(screen.queryByRole("button", { name: DEFAULT_QR_SCANNER_LABELS.allowCamera })).toBeNull();
	});

	it("draws the camera and its buttons without a test id, and stays looking when the camera reports ready again", async () => {
		cameraPermission.current = permissionOf(true, true);
		await render(onPhone(<QrScanner visible engine="camera" onScan={jest.fn()} onClose={jest.fn()} />));

		await act((): void => {
			latestCameraProps.current?.onCameraReady?.();
		});

		expect(screen.getByRole("button", { name: DEFAULT_QR_SCANNER_LABELS.torchOn })).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: DEFAULT_QR_SCANNER_LABELS.scanFromGallery })).toBeOnTheScreen();
	});

	it("shows the gallery button busy while a photo is picked, and ignores another press meanwhile", async () => {
		cameraPermission.current = permissionOf(true, true);
		const pickImage = jest.fn((): ReturnType<GalleryScanDevice["pickImage"]> => new Promise((): void => undefined));
		await render(
			onPhone(<QrScanner visible engine="camera" onScan={jest.fn()} onClose={jest.fn()} galleryDevice={{ pickImage, decode: () => Promise.resolve([]) }} testID="scanner" />),
		);

		await fireEvent.press(screen.getByTestId("scanner-gallery"));
		await fireEvent.press(screen.getByTestId("scanner-gallery"));

		expect(pickImage).toHaveBeenCalledTimes(1);
	});

	it("says a photo held no code under the permission request, and says nothing there without a gallery", async () => {
		cameraPermission.current = permissionOf(false, true);
		await render(onPhone(<QrScanner visible engine="camera" onScan={jest.fn()} onClose={jest.fn()} galleryDevice={NO_CODE_LIBRARY} />));

		await act(async (): Promise<void> => {
			await fireEvent.press(screen.getByRole("button", { name: DEFAULT_QR_SCANNER_LABELS.scanFromGallery }));
		});
		expect(screen.getByText(DEFAULT_QR_SCANNER_LABELS.galleryNoCode)).toBeOnTheScreen();

		await render(onPhone(<QrScanner visible engine="camera" allowGallery={false} onScan={jest.fn()} onClose={jest.fn()} />));
		expect(screen.queryByText(DEFAULT_QR_SCANNER_LABELS.galleryNoCode)).toBeNull();
	});

	it("locks onto a code without the lock's motion under Reduce Motion", async () => {
		mockReducedMotion = true;
		cameraPermission.current = permissionOf(true, true);
		await render(onPhone(<QrScanner visible engine="camera" onScan={jest.fn()} onClose={jest.fn()} />));

		await act((): void => {
			latestCameraProps.current?.onBarcodeScanned?.(scannedBarcode("pos-pair:v1:ABCD2345"));
		});

		expect(screen.getByText(DEFAULT_QR_SCANNER_LABELS.found)).toBeOnTheScreen();
	});
});

describe("QrScanFromGalleryButton edges", () => {
	it("says a photo held no code, under a button that carries the caller's test id", async () => {
		await render(<QrScanFromGalleryButton onScan={jest.fn()} galleryDevice={NO_CODE_LIBRARY} testID="gallery" />);

		await act(async (): Promise<void> => {
			await fireEvent.press(screen.getByTestId("gallery"));
		});

		await waitFor((): void => {
			expect(screen.getByText(DEFAULT_QR_SCANNER_LABELS.galleryNoCode)).toBeOnTheScreen();
		});
	});
});
