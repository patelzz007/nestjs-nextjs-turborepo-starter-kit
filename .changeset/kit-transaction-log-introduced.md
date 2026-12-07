---
"@kit/transaction-log": minor
---

Introduce `@kit/transaction-log`: an append-only, human-readable log kept as one text file per local day. `DayFileLogWriter` appends asynchronously in the order handed in (never interleaved), creates the folder on demand, isolates a failed write, and purges day files past their retention; `DayFileNaming` names a day's file and recognises only its own. The calendar (`localDayOf`) and the entry text are the product's.
