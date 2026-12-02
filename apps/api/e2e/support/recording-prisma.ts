// A Prisma client for unit specs of the infrastructure adapters: every delegate call (`db.user.findMany(args)`) and
// every raw statement (`db.$queryRaw`) is recorded under its operation name ("user.findMany", "$queryRaw") and answered
// with what the spec queued for that operation, or an empty result of the operation's own shape. The SQL itself is
// proven against a real database by the e2e suites; these specs prove what an adapter asks for and what it makes of
// the answer.

import { z } from "zod";

import { RequestContextService } from "../../src/platform/infrastructure/context/request-context";
import { PrismaService } from "../../src/prisma/prisma.service";
import { TenantTransactionService } from "../../src/prisma/tenant-transaction.service";
import type { Passed } from "./controller-harness";
import { createTestTypedConfig } from "./test-api-env";

/** One operation the adapter ran: its name ("user.findMany", "$queryRaw") and the arguments it passed. */
export interface PrismaCall {
	readonly operation: string;
	readonly args: readonly Passed[];
}

type Operation = (...args: readonly Passed[]) => Passed;

const CallableSchema = z.custom<(client: PrismaService) => Passed>((value) => value instanceof Function, "a transaction callback");
const BatchSchema = z.array(z.custom<Passed>(() => true));
const TemplateSchema = z.array(z.string());
const NameSchema = z.string().refine((name: string): boolean => name !== "then");

/** `PrismaService`'s own methods (not model delegates), recorded and answered like any operation. */
const CLIENT_METHODS: ReadonlySet<string> = new Set(["ensureConnected"]);

/** Operations whose empty answer is a list. */
const LIST_OPERATIONS: ReadonlySet<string> = new Set(["findMany", "groupBy", "$queryRaw", "$queryRawUnsafe"]);
/** Operations whose empty answer is "nothing found". */
const NULLABLE_OPERATIONS: ReadonlySet<string> = new Set(["findFirst", "findUnique"]);
/** Operations whose empty answer is a number of rows (raw statements: rows affected). */
const COUNT_OPERATIONS: ReadonlySet<string> = new Set(["count", "$executeRaw", "$executeRawUnsafe"]);
/** Operations whose empty answer is a batch payload (`{ count }`). */
const BATCH_OPERATIONS: ReadonlySet<string> = new Set(["updateMany", "deleteMany", "createMany", "updateManyAndReturn"]);

/** What an operation answers when the spec queued nothing for it: an empty result of its own shape. */
function emptyAnswer(method: string): Passed {
	if (LIST_OPERATIONS.has(method)) {
		return [];
	}
	if (NULLABLE_OPERATIONS.has(method)) {
		return null;
	}
	if (COUNT_OPERATIONS.has(method)) {
		return 0;
	}
	return BATCH_OPERATIONS.has(method) ? { count: 0 } : {};
}

/** A `Prisma.sql` fragment, read by shape (the runtime exports no `Sql` class to test against). */
const SqlFragmentSchema = z.object({ sql: z.string(), values: z.array(z.custom<Passed>(() => true)) });

/** A `Prisma.sql` fragment's SQL text (`?` placeholders), or null for any other value. */
export function fragmentSql(value: Passed): string | null {
	const fragment = SqlFragmentSchema.safeParse(value);
	return fragment.success ? fragment.data.sql : null;
}

/** A `Prisma.sql` fragment's bound values, or null for any other value. */
export function fragmentValues(value: Passed): readonly Passed[] | null {
	const fragment = SqlFragmentSchema.safeParse(value);
	return fragment.success ? fragment.data.values : null;
}

/** The text of a raw statement's SQL: a `Prisma.sql` fragment's text, or a tagged template's strings joined by `?`. */
export function sqlText(args: readonly Passed[]): string {
	const [statement] = args;
	const template = TemplateSchema.safeParse(statement);
	return template.success ? template.data.join("?") : (fragmentSql(statement) ?? "");
}

/** The SQL text of every `Prisma.sql` fragment a raw statement interpolated, in order. */
export function interpolatedSql(args: readonly Passed[]): readonly string[] {
	return args.flatMap((arg: Passed): string[] => {
		const sql = fragmentSql(arg);
		return sql === null ? [] : [sql];
	});
}

/** Records and answers every operation run on {@link RecordingPrisma.client}. */
export class RecordingPrisma {
	public readonly calls: PrismaCall[] = [];
	private readonly answers = new Map<string, Passed[]>();
	private readonly failures = new Map<string, Error>();
	/** The client handed to the adapter under test: a real `PrismaService` (never connected) whose operations are recorded. */
	public readonly client: PrismaService;

	public constructor() {
		this.client = new Proxy(new PrismaService(createTestTypedConfig()), {
			get: (target: PrismaService, property: string | symbol): Passed => {
				const name = NameSchema.safeParse(property);
				if (!name.success) {
					return undefined;
				}
				if (name.data === "$transaction") {
					return (work: Passed): Passed => this.transaction(work);
				}
				return name.data.startsWith("$") || CLIENT_METHODS.has(name.data) ? this.operation(name.data, name.data) : this.delegate(name.data);
			},
		});
	}

	/**
	 * The real {@link TenantTransactionService} over the recording client: every transaction it opens (its session
	 * statement included) runs on {@link client}, so an adapter built on it is tested through its own transaction code.
	 */
	public transactions(): TenantTransactionService {
		return new TenantTransactionService(this.client, new RequestContextService());
	}

	/**
	 * Queues answers for `operation`: each call takes the next one, and the last one keeps answering. An answer that is
	 * an Error rejects the call instead.
	 */
	public answer(operation: string, ...values: readonly Passed[]): this {
		this.answers.set(operation, [...values]);
		return this;
	}

	/** Makes every later call to `operation` reject with `error`. */
	public rejectWith(operation: string, error: Error): this {
		this.failures.set(operation, error);
		return this;
	}

	/** The arguments of each call to `operation`, in order. */
	public callsTo(operation: string): readonly (readonly Passed[])[] {
		return this.calls.filter((call: PrismaCall): boolean => call.operation === operation).map((call: PrismaCall): readonly Passed[] => call.args);
	}

	/** The arguments of the first call to `operation` (none when it was never called). */
	public firstCall(operation: string): readonly Passed[] {
		const [first = []] = this.callsTo(operation);
		return first;
	}

	/** The first argument of each call to `operation` (a delegate's one `args` object), in order. */
	public argsOf(operation: string): readonly Passed[] {
		return this.callsTo(operation).map(([first]: readonly Passed[]): Passed => first);
	}

	/** The SQL text of each raw statement run through `operation` ("$queryRaw", "$executeRaw", …), in order. */
	public sqlOf(operation: string): readonly string[] {
		return this.callsTo(operation).map(sqlText);
	}

	/** The operation names run so far, in order. */
	public operations(): readonly string[] {
		return this.calls.map((call: PrismaCall): string => call.operation);
	}

	/** Forgets every call, answer and failure. */
	public reset(): void {
		this.calls.length = 0;
		this.answers.clear();
		this.failures.clear();
	}

	private transaction(work: Passed): Passed {
		this.calls.push({ operation: "$transaction", args: [work] });
		const callback = CallableSchema.safeParse(work);
		if (callback.success) {
			return Promise.resolve().then((): Passed => callback.data(this.client));
		}
		const batch = BatchSchema.safeParse(work);
		return Promise.all((batch.success ? batch.data : []).map((item: Passed): Promise<Passed> => Promise.resolve(item)));
	}

	private delegate(model: string): object {
		return new Proxy(
			{},
			{
				get: (_target: object, property: string | symbol): Operation | undefined => {
					const method = NameSchema.safeParse(property);
					return method.success ? this.operation(`${model}.${method.data}`, method.data) : undefined;
				},
			},
		);
	}

	private operation(operation: string, method: string): Operation {
		return (...args: readonly Passed[]): Passed => {
			this.calls.push({ operation, args });
			const failure = this.failures.get(operation);
			if (failure !== undefined) {
				return Promise.reject(failure);
			}
			const queued = this.answers.get(operation);
			const [next, ...rest] = queued ?? [];
			if (queued !== undefined && rest.length > 0) {
				this.answers.set(operation, rest);
			}
			const answer: Passed = queued === undefined || queued.length === 0 ? emptyAnswer(method) : next;
			return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
		};
	}
}
