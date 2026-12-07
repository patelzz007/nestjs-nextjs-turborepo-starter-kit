// HTTP plumbing for NestJS on Fastify: the routed path a security decision must use, Server-Sent Events handling
// (detection, the server-closing signal and the interceptor that ends streams on shutdown, the OpenAPI response
// decorator), the slow-request interceptor, bracket query parsing, JSON Schema nullable folding, the envelope opt-out
// and the zod → OpenAPI converter; the exception pipeline (mapper, classifiers, the one exception filter). The
// product's guards, its error-code table and its database client's classifier stay in the product.
export {
	ApiExceptionFilter,
	AppErrorClassifier,
	ClientStatusErrorClassifier,
	DomainErrorClassifier,
	ExceptionMapper,
	HttpExceptionClassifier,
	type ApiExceptionFilterPorts,
	type ApiFailureRecord,
	type DomainErrorTable,
	type ExceptionClassifier,
	type ExceptionMappingOptions,
	type FailedRequestLog,
	type KnownDomainError,
	type MappedError,
} from "./errors/index";
export { ApiEventStreamResponse, EVENT_STREAM_MEDIA_TYPE } from "./event-stream/api-event-stream.decorator";
export { ApiVersioning, ConflictingApiVersionsError, type ApiVersioningOptions } from "./versioning/api-versioning";
export { isEventStreamRequest } from "./event-stream/event-stream-request";
export { EventStreamShutdownInterceptor } from "./event-stream/event-stream-shutdown.interceptor";
export { HttpServerClosing } from "./event-stream/http-server-closing";
export { HttpServerClosingModule } from "./event-stream/http-server-closing.module";
export { PerformanceInterceptor, SLOW_REQUEST_THRESHOLD_MS } from "./interceptors/performance.interceptor";
export { zodStandardSchemaConverter, zodToOpenApi, type OpenApiSchema, type ZodOpenApiConversion, type ZodSchemaDirection } from "./openapi/zod-openapi-schema";
export { serializeOpenApiArtifact, sortJsonKeys } from "./openapi/openapi-artifact";
export { decodedRequestPath, routeTemplateOf, type RoutedRequest } from "./routing/routed-path";
export { BracketQueryPipe } from "./validation/bracket-query.pipe";
export { nullableAsTypeLists } from "./validation/json-schema-nullable";
export { SKIP_ENVELOPE, SkipEnvelope } from "./validation/skip-envelope.decorator";
export { AJV_STRING_FORMATS, ZodValidationPipe, type ZodValidationPipeOptions } from "./validation/zod-validation.pipe";
export { ZodBody, ZodListQuery, ZodParam, ZodParams, ZodQuery } from "./validation/zod-request.decorators";
export {
	FileResponseContractMetadata,
	getFileResponseContract,
	getResponseContract,
	ResponseContract,
	ZodFileResponse,
	ZodPaginatedResponse,
	ZodRawResponse,
	ZodResponse,
	type FileResponseContract,
	type FileResponseDecorator,
	type ResponseContractTarget,
	type ResponseInput,
	type RouteResponseContract,
	type TypedResponseDecorator,
	type ZodResponseOptions,
} from "./validation/zod-response.decorators";
export { ApiErrorResponseDto, SWAGGER_METADATA_FACTORY } from "./openapi/api-error-response.dto";
export { ResponseInterceptor, type CorrelationIdSource } from "./interceptors/response.interceptor";
