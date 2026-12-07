import { fastify, type FastifyRequest } from "fastify";

/**
 * A real `FastifyRequest`, produced by routing an injected request through a throwaway Fastify instance — for unit
 * tests of interceptors and guards that read the request.
 */
export async function captureFastifyRequest(options: { readonly headers: Record<string, string>; readonly payload?: string }): Promise<FastifyRequest> {
	const app = fastify();
	const holder: { request?: FastifyRequest } = {};
	app.post("/capture", (request: FastifyRequest): Promise<object> => {
		holder.request = request;
		return Promise.resolve({});
	});
	await app.ready();
	await app.inject({
		method: "POST",
		url: "/capture",
		headers: { "content-type": "application/json", ...options.headers },
		payload: options.payload ?? "{}",
	});
	await app.close();
	if (holder.request === undefined) {
		throw new Error("Fastify did not route the capture request");
	}
	return holder.request;
}
