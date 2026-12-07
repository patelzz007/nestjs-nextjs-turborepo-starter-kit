// The exception pipeline: the Strategy-based mapper with the framework classifiers, the domain-error classifier over
// a product's table, and the one exception filter that turns a mapping into the error envelope.

export { ApiExceptionFilter, type ApiExceptionFilterPorts, type ApiFailureRecord, type FailedRequestLog } from "./api-exception.filter";
export { DomainErrorClassifier, type DomainErrorTable, type KnownDomainError } from "./domain-error.classifier";
export {
	AppErrorClassifier,
	ClientStatusErrorClassifier,
	ExceptionMapper,
	HttpExceptionClassifier,
	type ExceptionClassifier,
	type ExceptionMappingOptions,
	type MappedError,
} from "./exception-mapper";
