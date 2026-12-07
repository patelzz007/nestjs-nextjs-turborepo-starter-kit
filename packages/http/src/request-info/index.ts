// @kit/http/request-info — who is calling and from where: the client IP behind trusted proxies, its address class, the
// CDN edge's location and the parsed User-Agent, and the request-start middleware that hands them to the product's
// request scope. Node only (node:net), no NestJS.
export { normalizeAddress, resolveClientIp, TrustedProxies, TrustProxyEnvSchema } from "./client-ip";
export { readEdgeLocation, type RequestEdgeLocation } from "./edge-location";
export { classifyIpAddress, type IpClassification, type IpVersion } from "./ip-classification";
export { RequestStartMiddleware, type RequestScopeRunner, type RequestStartSeed } from "./request-start";
export { parseUserAgent, type ParsedUserAgent } from "./user-agent";
export { MAX_USER_AGENT_LENGTH, readUserAgent, readUserAgentHeader } from "./user-agent-header";
