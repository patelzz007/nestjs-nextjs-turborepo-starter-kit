// What an audit record or a log line may keep: one list of secret field names redacted everywhere (structured log
// data, URLs, pino paths), the personal-data mask policy both audit trails share, and the bounded description of
// why something failed. The audit tables, the request-entry builder and the trail itself stay in the product.
export * from "./contracts";
export * from "./data-policy";
export * from "./error-detail";
export * from "./redaction";
