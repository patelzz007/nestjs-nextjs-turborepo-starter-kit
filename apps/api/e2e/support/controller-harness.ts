import "reflect-metadata";
import { isDeepStrictEqual } from "node:util";

import type { Provider, Type } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

/** Any value a route hands its collaborators, or a collaborator answers with (every JavaScript value). */
export type Passed = object | string | number | boolean | bigint | symbol | null | undefined;

/** One call a mounted class made to one of its injected collaborators. */
export interface RecordedCall {
	readonly method: string;
	readonly args: readonly Passed[];
}

/** A route handler or collaborator method, called with whatever the router (or the route) passes. */
type Callable = (...args: readonly Passed[]) => Passed;

const CallableSchema = z.custom<Callable>((value) => value instanceof Function, "a method");

/** A collaborator property read as a method: a string name, except `then` (a collaborator is not a promise). */
const MethodNameSchema = z.string().refine((name: string): boolean => name !== "then");

/** What every collaborator method answers unless the test sets an answer for it: an empty result. */
const DEFAULT_ANSWER: Passed = {};

/**
 * Stands in for every collaborator a class injects (`useMocker`): each method call is recorded and answered with the
 * answer the test set for that method name, or {@link DEFAULT_ANSWER}. Answers are handed back as resolved promises,
 * which both `await` and `return` treat like the services' own promises.
 */
export class CollaboratorRecorder {
	public readonly calls: RecordedCall[] = [];
	private readonly answers = new Map<string, Passed>();
	private readonly synchronous = new Set<string>();
	private readonly failures = new Map<string, Error>();

	/** Makes every later call to `method` (on any collaborator) answer `value`, as a resolved promise. */
	public answer(method: string, value: Passed): this {
		this.answers.set(method, value);
		return this;
	}

	/** Makes every later call to `method` answer `value` itself: for a collaborator method that is synchronous. */
	public answerNow(method: string, value: Passed): this {
		this.synchronous.add(method);
		return this.answer(method, value);
	}

	/** Makes every later call to `method` reject with `error`: a collaborator that fails. */
	public rejectWith(method: string, error: Error): this {
		this.failures.set(method, error);
		return this;
	}

	/** Forgets every call, answer and failure, for the next case on the same mounted class. */
	public reset(): void {
		this.calls.length = 0;
		this.answers.clear();
		this.synchronous.clear();
		this.failures.clear();
	}

	/** The calls made to `method`, in order. */
	public callsTo(method: string): readonly (readonly Passed[])[] {
		return this.calls.filter((call: RecordedCall): boolean => call.method === method).map((call: RecordedCall): readonly Passed[] => call.args);
	}

	/** A collaborator whose every method records its call. `then` stays absent, so awaiting the collaborator itself is not mistaken for a promise. */
	public collaborator(): object {
		return new Proxy(
			{},
			{
				get: (_target: object, property: string | symbol): Callable | undefined => {
					const method = MethodNameSchema.safeParse(property);
					if (!method.success) {
						return undefined;
					}
					return (...args: readonly Passed[]): Passed => {
						this.calls.push({ method: method.data, args });
						const failure: Error | undefined = this.failures.get(method.data);
						if (failure !== undefined) {
							return Promise.reject(failure);
						}
						const answer: Passed = this.answers.has(method.data) ? this.answers.get(method.data) : DEFAULT_ANSWER;
						return this.synchronous.has(method.data) ? answer : Promise.resolve(answer);
					};
				},
			},
		);
	}
}

/** A command or query class (anything constructed with `new`, read by its prototype and name). */
export interface MessageClass {
	readonly prototype: object;
	readonly name: string;
}

/**
 * Matches a dispatched command or query: an instance of exactly `type` whose own fields deep-equal `fields`. Lets a
 * case name the message a route sends without rebuilding its typed input (a route passes its input on unchanged).
 */
class SentMessage {
	public constructor(
		private readonly type: MessageClass,
		private readonly fields: object,
	) {}

	public asymmetricMatch(other: Passed): boolean {
		return other instanceof Object && Reflect.getPrototypeOf(other) === this.type.prototype && isDeepStrictEqual({ ...other }, this.fields);
	}

	public toString(): string {
		return `${this.type.name} ${JSON.stringify(this.fields)}`;
	}

	public toAsymmetricMatcher(): string {
		return this.toString();
	}
}

/** Expects a dispatched `type` with these fields (see {@link SentMessage}). */
export function sent(type: MessageClass, fields: object): object {
	return new SentMessage(type, fields);
}

/** A class mounted with recording collaborators, and the recorder that saw its calls. */
export interface Mounted<TClass extends object> {
	readonly instance: TClass;
	readonly recorder: CollaboratorRecorder;
	readonly close: () => Promise<void>;
}

/**
 * Builds `type` (a controller, or a provider such as a cron or a processor) through Nest's own injector, with every
 * injected collaborator replaced by a {@link CollaboratorRecorder} collaborator — except the `real` providers given (a
 * configuration value, say), which are injected as they are.
 */
export async function mountWithRecorder<TClass extends object>(type: Type<TClass>, kind: "controller" | "provider", real: readonly Provider[] = []): Promise<Mounted<TClass>> {
	const recorder = new CollaboratorRecorder();
	const moduleRef: TestingModule = await Test.createTestingModule(kind === "controller" ? { controllers: [type], providers: [...real] } : { providers: [type, ...real] })
		.useMocker((): object => recorder.collaborator())
		.compile();
	return { instance: moduleRef.get(type), recorder, close: (): Promise<void> => moduleRef.close() };
}

/**
 * One route (or job method) that hands its work to exactly one collaborator method: called with `args`, it calls
 * `calls` with `with`, and replies with `replies` — by default exactly what the collaborator answered (`answer`, by
 * default a marker object naming the method, so a route that dropped or replaced the answer fails).
 */
export interface DispatchCase<TClass extends object> {
	readonly handler: keyof TClass & string;
	readonly args: readonly Passed[];
	readonly calls: string;
	readonly with: readonly Passed[];
	readonly answer?: Passed;
	readonly replies?: Passed;
	/** The collaborator method is synchronous: it answers the value itself, not a promise. */
	readonly synchronous?: true;
	/**
	 * Calls the route makes after the one it dispatches (an `@TrackAuthFlow` route records its outcome), each matched
	 * by method and by the fields its one argument must have.
	 */
	readonly alsoRecords?: readonly { readonly method: string; readonly matching: object }[];
}

/** Runs one {@link DispatchCase} against a mounted class. */
export async function expectDispatch<TClass extends object>(mounted: Mounted<TClass>, dispatch: DispatchCase<TClass>): Promise<void> {
	mounted.recorder.reset();
	const answer: Passed = "answer" in dispatch ? dispatch.answer : { answeredBy: dispatch.calls };
	if (dispatch.synchronous === true) {
		mounted.recorder.answerNow(dispatch.calls, answer);
	} else {
		mounted.recorder.answer(dispatch.calls, answer);
	}

	const reply: Passed = await callHandler(mounted.instance, dispatch.handler, dispatch.args);

	const [dispatched, ...followUps] = mounted.recorder.calls;
	expect(dispatched).toEqual({ method: dispatch.calls, args: dispatch.with });
	expect(followUps).toMatchObject((dispatch.alsoRecords ?? []).map(({ method, matching }) => ({ method, args: [matching] })));
	expect(reply).toEqual("replies" in dispatch ? dispatch.replies : answer);
}

/** Declares one test per {@link DispatchCase}, all against one class mounted with recording collaborators. */
export function describeRoutes<TClass extends object>(type: Type<TClass>, kind: "controller" | "provider", cases: readonly DispatchCase<TClass>[]): void {
	describe(`${type.name} dispatch`, () => {
		let mounted: Mounted<TClass> | undefined;

		beforeAll(async () => {
			mounted = await mountWithRecorder(type, kind);
		});

		afterAll(async () => {
			await mounted?.close();
		});

		it.each(cases)("$handler hands its work to $calls", async (dispatch: DispatchCase<TClass>) => {
			if (mounted === undefined) {
				throw new Error(`${type.name} was not mounted`);
			}
			await expectDispatch(mounted, dispatch);
		});
	});
}

/**
 * Calls `instance[method]` the way Nest's router calls a handler: with the values the parameter decorators and pipes
 * produced, already validated. The answer is awaited, so a sync and an async handler read the same.
 */
export async function callHandler<TClass extends object>(instance: TClass, method: keyof TClass & string, args: readonly Passed[]): Promise<Passed> {
	const handler: Callable = CallableSchema.parse(Object.getOwnPropertyDescriptor(Object.getPrototypeOf(instance), method)?.value);
	return Promise.resolve(handler.call(instance, ...args));
}
