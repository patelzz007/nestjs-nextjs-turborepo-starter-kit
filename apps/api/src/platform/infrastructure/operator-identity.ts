import { hostname, userInfo } from "node:os";

/** Who ran the command: recorded in the audit rows next to the system actor. */
export interface OperatorIdentity {
	readonly osUser: string;
	readonly host: string;
}

/** Placeholder when the operating system cannot say (no passwd entry for the uid, e.g. a minimal container). */
export const UNKNOWN_OPERATOR_FIELD = "unknown";

export interface OperatorIdentityProvider {
	current(): OperatorIdentity;
}

/** What the provider asks the operating system (`node:os`; a test passes its own answers). */
export interface OperatingSystemIdentity {
	userInfo(): { readonly username: string };
	hostname(): string;
}

/** The OS user and hostname of the process. */
export class NodeOperatorIdentityProvider implements OperatorIdentityProvider {
	public constructor(private readonly os: OperatingSystemIdentity = { userInfo, hostname }) {}

	public current(): OperatorIdentity {
		return { osUser: this.osUser(), host: this.host() };
	}

	private osUser(): string {
		try {
			return this.os.userInfo().username;
		} catch {
			// `userInfo()` throws when the uid has no passwd entry; the audit row still names the host.
			return UNKNOWN_OPERATOR_FIELD;
		}
	}

	private host(): string {
		return this.os.hostname() || UNKNOWN_OPERATOR_FIELD;
	}
}
