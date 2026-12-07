---
"@kit/rate-limit": minor
---

Add the policy registry (`RateLimitPolicyRegistry`, `describeWindow`, `describeSlidingWindow`, `describeTokenBucket`) and the refusal log (`RateLimitRefusalLog`, `maskSubject`): every refusal is one log line naming only the policy and subject kind, plus an entry in a capped Redis stream with the subject masked and an HMAC reference that resolves to the raw subject for a day. The log takes its Redis client, a subject-reference secret, a key function and a logger; it reads no configuration.
