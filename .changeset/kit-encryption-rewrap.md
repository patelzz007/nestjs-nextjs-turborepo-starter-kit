---
"@kit/encryption": minor
---

Add `rewrapDataKeys(kms, store, pageSize)`: re-wraps every stored data key that is not wrapped with the provider's current key-encryption key, paging through a `WrappedKeyStore`, unwrapping and re-wrapping outside any transaction and swapping each key in by compare-and-swap. A key that cannot be unwrapped is reported in `failures`, never thrown.
