// ============================================
// @kit/api-client/passkeys — the browser's half of a passkey ceremony
// ============================================
// Browsers only (it calls `navigator.credentials` through @simplewebauthn/browser, an optional peer). The server half
// is `@kit/passkeys`; both speak `@kit/passkeys/contracts`.
//
// Design: Facade — one entry; ISP — kept out of the core so a client without passkeys never loads the library.

export {
	createPasskeyCredential,
	creationOptionsJson,
	getPasskeyAssertion,
	passkeyBrowserFailureOf,
	passkeysSupported,
	requestOptionsJson,
	type PasskeyBrowserFailure,
} from "./browser-passkeys";
