# `@kit/transaction-log`

An append-only, human-readable log kept as one text file per local day (`transactions-2026-10-26.txt`), for a
second, greppable copy of what a service did. `DayFileLogWriter` appends text to the day file of an instant —
asynchronously, in the order handed in, never interleaved, the folder created on the first write — and deletes the day
files past their retention. A failed write rejects only its own promise; later appends still run.

What an entry says is the product's: it renders the text and hands it in. The calendar is the product's too:
`localDayOf(epochMs)` says which day an instant falls on in the log's time zone, so the kit needs no time-zone
database.

| | |
|---|---|
| **Runtime** | Node (`node:fs/promises`) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies** | None |
| **Forbidden consumers** | Browser bundles and mobile apps |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/transaction-log` | `DayFileLogWriter` (`append`, `flush`, `purgeExpired`, `onApplicationShutdown`), `DayFileLogOptions`, `DayFileLogPurgeResult`, `DayFileNaming` (`fileName(day)`, `dayOf(fileName)`) |

## Options

| Option | What it is |
|---|---|
| `directory` | The folder of the day files (absolute) |
| `retentionDays` | Day files older than this many days are deleted by `purgeExpired` |
| `localDayOf(epochMs)` | The `YYYY-MM-DD` day of an instant in the log's time zone |
| `naming` | `new DayFileNaming(prefix, extension)` |

```ts
const writer = new DayFileLogWriter({
	directory: "/var/log/app/transactions",
	retentionDays: 30,
	localDayOf: (epochMs) => localDateInTimeZone(epochMs, "Asia/Kuala_Lumpur"),
	naming: new DayFileNaming("transactions-", ".txt"),
});
void writer.append(entry.occurredAt, render(entry)).catch(report);
```

Ordering holds within one process. Several instances appending to one shared folder should go through a single
worker (the API uses a BullMQ queue with a global concurrency of one).

## Required models

None.

## Tests

Unit tests in `__tests__/` against a real temporary folder, 100% on all four coverage metrics (R11).
