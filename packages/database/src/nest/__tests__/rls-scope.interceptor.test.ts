import { AsyncLocalStorage } from "node:async_hooks";

import type { CallHandler, ExecutionContext } from "@nestjs/common";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { firstValueFrom, Observable, of } from "rxjs";
import { describe, expect, it } from "vitest";

import { RlsScopeInterceptor, type RequestRlsScope } from "../rls-scope.interceptor";

/** A scope decision that records the contexts it was asked about. */
function scopeOf(value: string, asked: ExecutionContext[]): RequestRlsScope<string> {
	return {
		scopeFor: (context: ExecutionContext): string => {
			asked.push(context);
			return value;
		},
	};
}

/** A handler that answers with whatever RLS scope it sees. */
function handlerSeeing(storage: AsyncLocalStorage<string>): CallHandler<string> {
	return { handle: (): Observable<string> => of(storage.getStore() ?? "no scope") };
}

describe("RlsScopeInterceptor", () => {
	it("decides the scope once and runs the handler inside it", async () => {
		const storage = new AsyncLocalStorage<string>();
		const asked: ExecutionContext[] = [];
		const context = new ExecutionContextHost([]);
		const interceptor = new RlsScopeInterceptor(storage, scopeOf("tenant-a", asked));

		await expect(firstValueFrom(interceptor.intercept(context, handlerSeeing(storage)))).resolves.toBe("tenant-a");
		expect(asked).toEqual([context]);
		expect(storage.getStore()).toBeUndefined();
	});

	it("keeps a later subscription inside the same scope (the handler runs when the chain subscribes)", async () => {
		const storage = new AsyncLocalStorage<string>();
		const interceptor = new RlsScopeInterceptor(storage, scopeOf("system:privacy.account.erase", []));
		const deferred: CallHandler<string> = {
			handle: (): Observable<string> =>
				new Observable<string>((subscriber) => {
					setTimeout(() => {
						subscriber.next(storage.getStore() ?? "no scope");
						subscriber.complete();
					}, 0);
				}),
		};

		await expect(firstValueFrom(interceptor.intercept(new ExecutionContextHost([]), deferred))).resolves.toBe("system:privacy.account.erase");
	});
});
