import type { HttpClientRequest } from "effect/http";

/**
 * The text body of a request, read without running anything: text bodies (what `withJsonBody` and form helpers
 * build) come back as their text; an empty body is null; any other body kind is its tag (`<Stream body>`), so a
 * reader sees it was not text.
 *
 * **How to use:** `requestBodyText(request)` inside an `HttpClient.make` handler.
 * **Where to use:** clients that hand a request to something that wants a string (the scripted test client, the
 * fetch-shaped bridge); never to read a vendor's answer.
 * **Design:** SRP — one projection of a request body, shared by both clients (DRY); the `switch` names each kind the
 * projection understands.
 */
export function requestBodyText(request: HttpClientRequest.HttpClientRequest): string | null {
	const { body } = request;
	switch (body._tag) {
		case "Empty":
			return null;
		case "Uint8Array":
			return new TextDecoder().decode(body.body);
		default:
			return `<${body._tag} body>`;
	}
}
