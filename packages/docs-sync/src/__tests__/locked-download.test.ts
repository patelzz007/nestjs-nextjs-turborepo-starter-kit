import { afterEach, describe, expect, it, vi } from "vitest";

import { AssetRefusedError, downloadImage, LIVE_DOWNLOAD_ENVIRONMENT, MAX_ASSET_BYTES, type DownloadEnvironment } from "../locked-download.ts";

const HOSTS: ReadonlySet<string> = new Set(["files.example"]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const URL_OK = "https://files.example/a.png";

function environment(respond: (url: string) => Response, addresses: readonly string[] = ["93.184.216.34"]): DownloadEnvironment {
	return {
		fetch: (input) => Promise.resolve(respond(String(input))),
		resolveHost: () => Promise.resolve(addresses),
	};
}

function image(bytes: Uint8Array<ArrayBuffer> = PNG, contentType = "image/png"): Response {
	return new Response(bytes, { status: 200, headers: { "content-type": contentType } });
}

describe("downloadImage", () => {
	it("downloads an image from an allowed host", async () => {
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => image()),
			),
		).resolves.toMatchObject({ extension: "png" });
	});

	it.each([
		["plain HTTP", "http://files.example/a.png", "Only HTTPS"],
		["another host", "https://evil.example/a.png", "own hosts"],
	])("refuses %s", async (_name, address, message) => {
		await expect(
			downloadImage(
				address,
				HOSTS,
				environment(() => image()),
			),
		).rejects.toThrow(message);
	});

	it.each(["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.169.254", "::", "::1", "::ffff:10.0.0.1", "fe80::1", "fc00::1"])(
		"refuses a host resolving to %s (SSRF)",
		async (address) => {
			await expect(
				downloadImage(
					URL_OK,
					HOSTS,
					environment(() => image(), [address]),
				),
			).rejects.toThrow("private address");
		},
	);

	it("refuses a host that resolves to nothing", async () => {
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => image(), []),
			),
		).rejects.toBeInstanceOf(AssetRefusedError);
	});

	it("checks every redirect hop", async () => {
		const redirect = (): Response => new Response(null, { status: 302, headers: { location: "https://evil.example/a.png" } });
		await expect(downloadImage(URL_OK, HOSTS, environment(redirect))).rejects.toThrow("own hosts");
	});

	it("follows a redirect that stays on allowed hosts", async () => {
		const respond = (url: string): Response => (url.endsWith("/a.png") ? new Response(null, { status: 302, headers: { location: "/b.png" } }) : image());
		await expect(downloadImage(URL_OK, HOSTS, environment(respond))).resolves.toMatchObject({ extension: "png" });
	});

	it("stops after too many redirects", async () => {
		const redirect = (): Response => new Response(null, { status: 302, headers: { location: "/again.png" } });
		await expect(downloadImage(URL_OK, HOSTS, environment(redirect))).rejects.toThrow("redirected more than");
	});

	it("refuses a redirect with no address", async () => {
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => new Response(null, { status: 302 })),
			),
		).rejects.toThrow("redirect to nowhere");
	});

	it("refuses a failed response", async () => {
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => new Response("gone", { status: 404 })),
			),
		).rejects.toThrow("answered 404");
	});

	it("refuses SVG, which can carry script", async () => {
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => image(new TextEncoder().encode("<svg/>"), "image/svg+xml")),
			),
		).rejects.toThrow("not accepted");
	});

	it("refuses a file whose contents are not what its type says", async () => {
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => image(new TextEncoder().encode("<html>"))),
			),
		).rejects.toThrow("its contents are not");
	});

	it("refuses a file over the size cap", async () => {
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => image(new Uint8Array(MAX_ASSET_BYTES + 1))),
			),
		).rejects.toThrow("byte limit");
	});

	it.each([
		["image/jpeg", "jpg", [0xff, 0xd8, 0xff, 0x00]],
		["image/gif", "gif", [0x47, 0x49, 0x46, 0x38, 0x39]],
		["image/webp", "webp", [0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]],
		["image/avif", "avif", [0x00, 0x00, 0x00, 0x00, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]],
	])("accepts a real %s file", async (contentType, extension, bytes) => {
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => image(new Uint8Array(bytes), contentType)),
			),
		).resolves.toMatchObject({ extension });
	});

	it("refuses a RIFF file that is not a WebP", async () => {
		const riff = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45]);
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => image(riff, "image/webp")),
			),
		).rejects.toThrow("its contents are not");
	});

	it("refuses an answer with no body, or with no type", async () => {
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => new Response(null, { status: 200, headers: { "content-type": "image/png" } })),
			),
		).rejects.toThrow("The file was empty");
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => new Response(PNG, { status: 200 })),
			),
		).rejects.toThrow('Files of type "" are not accepted');
	});

	it("reads the type with its parameters", async () => {
		await expect(
			downloadImage(
				URL_OK,
				HOSTS,
				environment(() => image(PNG, "IMAGE/PNG; charset=binary")),
			),
		).resolves.toMatchObject({ extension: "png" });
	});
});

describe("LIVE_DOWNLOAD_ENVIRONMENT", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("resolves a host name to every address it has", async () => {
		await expect(LIVE_DOWNLOAD_ENVIRONMENT.resolveHost("localhost")).resolves.toContainEqual(expect.stringMatching(/^(?:127\.0\.0\.1|::1)$/u));
	});

	it("fetches through the global fetch, passing the request on", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(image());
		vi.stubGlobal("fetch", fetch);
		const init: RequestInit = { redirect: "manual" };

		await LIVE_DOWNLOAD_ENVIRONMENT.fetch(URL_OK, init);

		expect(fetch).toHaveBeenCalledWith(URL_OK, init);
	});
});
