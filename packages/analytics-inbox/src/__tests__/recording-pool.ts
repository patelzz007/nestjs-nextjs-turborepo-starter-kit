import type { SqlParameter, SqlPool, SqlPoolClient, SqlResult, SqlRow } from "../pg-inbox-store";

// A stand-in for the consumer's Postgres pool, shared by the `PgInboxStore` specs: it records every statement and
// answers by the first matching rule (else no rows). The SQL itself runs against Postgres in analytics-consumer's
// e2e suite.

export interface Statement {
	readonly text: string;
	readonly values: readonly SqlParameter[];
}

export function result(rows: readonly SqlRow[], rowCount: number | null = rows.length): SqlResult {
	return { rows, rowCount };
}

export class RecordingPool implements SqlPool {
	public readonly statements: Statement[] = [];
	public readonly released: (Error | undefined)[] = [];
	public lockFree = true;
	public failOn: string | null = null;
	public failRollback = false;
	public answers: { readonly match: string; readonly result: SqlResult }[] = [];

	public query(text: string, values: SqlParameter[] = []): Promise<SqlResult> {
		this.statements.push({ text, values });
		if (text.includes("pg_try_advisory_xact_lock")) {
			return Promise.resolve(result([{ locked: this.lockFree }]));
		}
		if (this.failOn !== null && text.includes(this.failOn)) {
			return Promise.reject(new Error(`failed: ${this.failOn}`));
		}
		if (this.failRollback && text === "ROLLBACK") {
			return Promise.reject(new Error("connection reset"));
		}
		const answer = this.answers.find((candidate) => text.includes(candidate.match));
		return Promise.resolve(answer?.result ?? result([], 0));
	}

	public connect(): Promise<SqlPoolClient> {
		return Promise.resolve({
			query: (text: string, values?: SqlParameter[]): Promise<SqlResult> => this.query(text, values),
			release: (destroy?: Error): void => {
				this.released.push(destroy);
			},
		});
	}

	/** Each statement's first three words, to read the order statements ran in. */
	public texts(): readonly string[] {
		return this.statements.map((statement) => statement.text.trim().split(/\s+/u).slice(0, 3).join(" "));
	}

	/** The values the first statement containing `fragment` ran with. */
	public valuesOf(fragment: string): readonly SqlParameter[] | undefined {
		return this.statements.find((statement) => statement.text.includes(fragment))?.values;
	}
}
