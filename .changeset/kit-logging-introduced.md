---
"@kit/logging": minor
---

Introduce `@kit/logging`: structured logging for NestJS services.

- `LogService` with request fields from a `LogFieldsSource` port, `@kit/audit` redaction of metadata, and one printed line per call under the call's context (the context used to be passed as a second message and printed as an extra line).
- `LoggerOperationalAlerts` (`@kit/core`'s `OperationalAlertPort` as a log line) and `OperationalAlertsLogModule`.
- Post-GC heap leak detection: `MemoryMonitorService`, `HeapGrowthDetector`, `NodePostGcHeapProbe`.
- `LoggingModule.forRoot({ logFieldsSource, memoryMonitor })`.
