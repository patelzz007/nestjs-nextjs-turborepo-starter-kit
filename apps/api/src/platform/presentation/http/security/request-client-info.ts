// The caller's IP and raw User-Agent as an audited security action records them (impersonation start and stop):
// `@kit/identity`'s `clientInfoOf`, which reads Fastify's trusted-proxy-aware `request.ip`.
export { clientInfoOf, type RequestClientInfo } from "@kit/identity";
