# `@kit/password`

Password storage and checks: the `PasswordHasher` port with its bcrypt implementation, and the breached-password
check — Have I Been Pwned's k-anonymity range search, in Effect with a Promise façade.

|                         |                                                                        |
| ----------------------- | ---------------------------------------------------------------------- |
| **Runtime**             | Node (bcrypt is native)                                                |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)           |
| **Dependencies**        | `bcrypt`, `@kit/effect` (the HIBP call), `zod`                         |
| **Forbidden consumers** | Browser and mobile code (server-only; listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Use

```ts
const hasher: PasswordHasher = new BcryptPasswordHasher(); // 12 rounds
const digest = await hasher.hash(password);
const matches = await hasher.verify(password, storedHash);

const breached: BreachedPasswordCheck = enabled
	? new HibpBreachedPasswordCheck(new HibpClient(), (reason) => log.warn(`breach check unavailable: ${reason}`))
	: new SkippedBreachedPasswordCheck();
const verdict = await breached.check(password); // "breached" | "clear" | "unavailable" | "skipped"
```

| Export | What it is |
| --- | --- |
| `PasswordHasher` | The port: `hash(password)`, `verify(password, storedHash)` |
| `BcryptPasswordHasher`, `DEFAULT_BCRYPT_ROUNDS` | bcrypt, 12 rounds by default |
| `BreachedPasswordCheck` | The port: `check(password)` answers a `BreachedPasswordVerdict`; never rejects |
| `HibpBreachedPasswordCheck` | Sends only the first 5 hex characters of the SHA-1 (k-anonymity); an outage answers `unavailable` (fails open) and reports why to the injected callback |
| `SkippedBreachedPasswordCheck` | The check switched off (Null Object) |
| `HibpClient`, `HibpApi`, `HibpOptionsSchema` | The range endpoint in Effect (2.5 s timeout, no retries: sign-up must not wait) |
| `rangeQueryOf`, `breachedIn` | The pure halves: the prefix/suffix split and reading the range body |

## Privacy

The password never leaves the process: only a 5-character SHA-1 prefix is sent, and the match against the returned
suffixes happens locally.

## Tests

Unit tests in `__tests__/` with scripted HTTP (the HIBP API is never called), 100% on all four coverage metrics (R11).
