// @kit/database/nest — the NestJS edge of the RLS plumbing: the interceptor that runs every request inside its row-level
// security scope. NestJS and rxjs are optional peers: the root entry stays framework-free.

export { RlsScopeInterceptor, type RequestRlsScope } from "./rls-scope.interceptor";
