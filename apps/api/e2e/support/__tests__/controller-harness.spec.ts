import { Controller, Get, Inject, Injectable } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { callHandler, CollaboratorRecorder, describeRoutes, expectDispatch, mountWithRecorder, sent } from "../controller-harness";

const GREETINGS = Symbol("GREETINGS");

interface Greetings {
	greet(name: string): Promise<string>;
	list(): Promise<readonly string[]>;
	size(): number;
	log(entry: { readonly name: string; readonly at: string }): Promise<void>;
}

/** A controller written the way the app's are: decorators applied as calls (the spec transformer has no decorator syntax). */
class GreetingController {
	/** A property, not a method: a route name the router could never call. */
	public readonly salutation: string = "Hello";

	public constructor(private readonly greetings: Greetings) {}

	public async hello(name: string): Promise<{ readonly message: string }> {
		return { message: await this.greetings.greet(name) };
	}

	public async names(): Promise<readonly string[]> {
		return [...(await this.greetings.list())];
	}

	public count(): number {
		return this.greetings.size();
	}

	public async greetTwice(name: string): Promise<void> {
		await this.greetings.greet(name);
		await this.greetings.log({ name, at: "now" });
	}
}
Inject(GREETINGS)(GreetingController, undefined, 0);
Controller("greetings")(GreetingController);
const helloDescriptor = Object.getOwnPropertyDescriptor(GreetingController.prototype, "hello");
if (helloDescriptor === undefined) {
	throw new Error("GreetingController.hello is missing");
}
Get(":name")(GreetingController.prototype, "hello", helloDescriptor);

/** A provider that injects the same collaborator. */
class GreetingJob {
	public constructor(private readonly greetings: Greetings) {}

	public run(): Promise<string> {
		return this.greetings.greet("cron");
	}
}
Inject(GREETINGS)(GreetingJob, undefined, 0);
Injectable()(GreetingJob);

describe("mountWithRecorder + callHandler", () => {
	it("records the collaborator call a route makes and hands back the collaborator's answer", async () => {
		const { instance, recorder, close } = await mountWithRecorder(GreetingController, "controller");
		recorder.answer("greet", "hi Ada");

		await expect(callHandler(instance, "hello", ["Ada"])).resolves.toEqual({ message: "hi Ada" });
		expect(recorder.calls).toEqual([{ method: "greet", args: ["Ada"] }]);
		expect(recorder.callsTo("greet")).toEqual([["Ada"]]);
		await close();
	});

	it("answers an unset method with an empty result, and mounts providers too", async () => {
		const { instance, recorder, close } = await mountWithRecorder(GreetingJob, "provider");

		await expect(instance.run()).resolves.toEqual({});
		expect(recorder.callsTo("greet")).toEqual([["cron"]]);
		await close();
	});

	it("makes a collaborator fail on request, until reset", async () => {
		const { instance, recorder, close } = await mountWithRecorder(GreetingController, "controller");
		recorder.rejectWith("greet", new Error("greeter down"));

		await expect(callHandler(instance, "hello", ["Ada"])).rejects.toThrow("greeter down");
		recorder.reset();
		await expect(callHandler(instance, "hello", ["Ada"])).resolves.toEqual({ message: {} });
		await close();
	});

	it("refuses to call something that is not a method", async () => {
		const { instance, close } = await mountWithRecorder(GreetingController, "controller");

		await expect(callHandler(instance, "salutation", [])).rejects.toThrow();
		await close();
	});
});

describe("expectDispatch", () => {
	it("passes when the route hands its input to the collaborator and replies with its answer, by default or as given", async () => {
		const mounted = await mountWithRecorder(GreetingController, "controller");

		await expectDispatch(mounted, { handler: "hello", args: ["Ada"], calls: "greet", with: ["Ada"], answer: "hi", replies: { message: "hi" } });
		await expectDispatch(mounted, { handler: "names", args: [], calls: "list", with: [], answer: ["Ada"] });
		await expectDispatch(mounted, { handler: "count", args: [], calls: "size", with: [], answer: 2, synchronous: true });
		await mounted.close();
	});

	it("checks the calls a route makes after the one it dispatches, and fails on a call nobody expected", async () => {
		const mounted = await mountWithRecorder(GreetingController, "controller");

		await expectDispatch(mounted, {
			handler: "greetTwice",
			args: ["Ada"],
			calls: "greet",
			with: ["Ada"],
			alsoRecords: [{ method: "log", matching: { name: "Ada" } }],
			replies: undefined,
		});
		await expect(expectDispatch(mounted, { handler: "greetTwice", args: ["Ada"], calls: "greet", with: ["Ada"], replies: undefined })).rejects.toThrow();
		await mounted.close();
	});

	it("fails when the route replies with something other than the collaborator's answer", async () => {
		const mounted = await mountWithRecorder(GreetingController, "controller");

		await expect(expectDispatch(mounted, { handler: "hello", args: ["Ada"], calls: "greet", with: ["Ada"] })).rejects.toThrow();
		await mounted.close();
	});
});

describeRoutes(GreetingController, "controller", [{ handler: "names", args: [], calls: "list", with: [], answer: ["Grace"] }]);

class GreetCommand {
	public constructor(
		public readonly actor: string,
		public readonly input: { readonly name: string },
	) {}
}

class OtherCommand {
	public constructor(
		public readonly actor: string,
		public readonly input: { readonly name: string },
	) {}
}

describe("sent", () => {
	it("matches a message of exactly that class with exactly those fields", () => {
		expect(new GreetCommand("user-1", { name: "Ada" })).toEqual(sent(GreetCommand, { actor: "user-1", input: { name: "Ada" } }));
		expect(new OtherCommand("user-1", { name: "Ada" })).not.toEqual(sent(GreetCommand, { actor: "user-1", input: { name: "Ada" } }));
		expect(new GreetCommand("user-1", { name: "Grace" })).not.toEqual(sent(GreetCommand, { actor: "user-1", input: { name: "Ada" } }));
		expect("GreetCommand").not.toEqual(sent(GreetCommand, {}));
	});

	it("describes itself by class and fields in a failure message", () => {
		expect(new SentMessageProbe().describe()).toBe('GreetCommand {"input":{"name":"Ada"}}');
	});
});

/** Reads the matcher's own description the way Vitest's diff does. */
class SentMessageProbe {
	public describe(): string {
		const matcher = sent(GreetCommand, { input: { name: "Ada" } });
		const DescribeSchema = z.object({ toAsymmetricMatcher: z.custom<() => string>((value) => value instanceof Function) }).loose();
		return DescribeSchema.parse(matcher).toAsymmetricMatcher.call(matcher);
	}
}

describe("CollaboratorRecorder", () => {
	it("is never mistaken for a promise, and reads no symbol as a method", () => {
		const collaborator = new CollaboratorRecorder().collaborator();

		expect(Reflect.get(collaborator, "then")).toBeUndefined();
		expect(Reflect.get(collaborator, Symbol.iterator)).toBeUndefined();
	});
});
