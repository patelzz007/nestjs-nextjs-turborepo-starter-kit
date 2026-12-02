import { act, renderHook } from "@testing-library/react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";

import { pickDocuments, pickImages, useFileUpload, type PickedFile } from "../use-file-upload";

jest.mock("expo-document-picker", (): { readonly getDocumentAsync: jest.Mock } => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-image-picker", (): { readonly launchImageLibraryAsync: jest.Mock } => ({ launchImageLibraryAsync: jest.fn() }));

const NOTE: PickedFile = { uri: "file:///cache/note.txt", name: "note.txt", size: 10, mimeType: "text/plain" };

describe("the pickers' answers without sizes or types", () => {
	it("keeps a document with no size or type as unknown", async () => {
		jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///cache/a.bin", name: "a.bin", lastModified: 0 }] });

		expect(await pickDocuments({ accept: [], multiple: false })).toStrictEqual([{ uri: "file:///cache/a.bin", name: "a.bin", size: null, mimeType: null }]);
	});

	it("names a photo by its file name, and keeps an unknown size and type as unknown; nothing when cancelled", async () => {
		jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
			canceled: false,
			assets: [{ uri: "file:///cache/IMG_2.heic", width: 10, height: 10, fileName: "Holiday.heic" }],
		});
		expect(await pickImages({ accept: [], multiple: false })).toStrictEqual([{ uri: "file:///cache/IMG_2.heic", name: "Holiday.heic", size: null, mimeType: null }]);

		jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({ canceled: true, assets: null });
		expect(await pickImages({ accept: [], multiple: true })).toStrictEqual([]);
	});
});

describe("useFileUpload limits and moves", () => {
	it("says a single-file limit in the singular, and a larger one in the plural", async () => {
		const one = await renderHook(() => useFileUpload({ maxFiles: 1 }));
		await act((): void => {
			one.result.current.addFiles([NOTE, { ...NOTE, uri: "file:///cache/b.txt" }]);
		});
		expect(one.result.current.errors).toStrictEqual(["You can add up to 1 file."]);

		const two = await renderHook(() => useFileUpload({ maxFiles: 2 }));
		await act((): void => {
			two.result.current.addFiles([NOTE, NOTE, NOTE]);
		});
		expect(two.result.current.errors).toStrictEqual(["You can add up to 2 files."]);
	});

	it("opens the photo library for images when no picker is given", async () => {
		jest
			.mocked(ImagePicker.launchImageLibraryAsync)
			.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///cache/IMG_3.jpg", width: 10, height: 10, fileName: null }] });
		const { result } = await renderHook(() => useFileUpload({ source: "images" }));

		await act(async (): Promise<void> => {
			await result.current.openPicker();
		});

		expect(result.current.files.map((file) => file.name)).toStrictEqual(["IMG_3.jpg"]);
	});

	it("opens the document picker by default, and keeps the files when a single-file picker returns nothing", async () => {
		jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValueOnce({ canceled: true, assets: null });
		const { result } = await renderHook(() => useFileUpload({ multiple: false }));
		await act((): void => {
			result.current.addFiles([NOTE]);
		});

		await act(async (): Promise<void> => {
			await result.current.openPicker();
		});

		expect(DocumentPicker.getDocumentAsync).toHaveBeenCalled();
		expect(result.current.files.map((file) => file.name)).toStrictEqual(["note.txt"]);
	});

	it("leaves the list as it is when asked to move a file it does not hold", async () => {
		const { result } = await renderHook(() => useFileUpload());
		await act((): void => {
			result.current.addFiles([NOTE]);
		});
		const before = result.current.files;

		await act((): void => {
			result.current.moveFile("missing", 0);
		});

		expect(result.current.files).toBe(before);
	});
});
