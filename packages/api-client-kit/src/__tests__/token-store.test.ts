import { describe, expect, it } from "vitest";

import { TOKEN_PROVIDER_SHAPE_MESSAGE, tokenProviderSchema, type TokenProvider } from "../token-store";

interface Pair {
	readonly accessToken: string;
	readonly refreshToken: string;
}

/** A class-based provider: its methods live on the prototype and use `this`. */
class MemoryProvider implements TokenProvider<Pair> {
	private _pair: Pair | null = null;

	public getAccessToken(): Promise<string | null> {
		return Promise.resolve(this._pair?.accessToken ?? null);
	}

	public getRefreshToken(): Promise<string | null> {
		return Promise.resolve(this._pair?.refreshToken ?? null);
	}

	public saveTokens(tokens: Pair): Promise<void> {
		this._pair = tokens;
		return Promise.resolve();
	}

	public clearTokens(): Promise<void> {
		this._pair = null;
		return Promise.resolve();
	}
}

describe("tokenProviderSchema", () => {
	const Schema = tokenProviderSchema<Pair>();

	it("passes a provider through untouched, so a class instance keeps its prototype and `this`", async () => {
		const provider = new MemoryProvider();

		const parsed = Schema.parse(provider);
		await parsed.saveTokens({ accessToken: "a", refreshToken: "r" });

		expect(parsed).toBe(provider);
		await expect(parsed.getAccessToken()).resolves.toBe("a");
		await expect(parsed.getRefreshToken()).resolves.toBe("r");
		await parsed.clearTokens();
		await expect(parsed.getAccessToken()).resolves.toBeNull();
	});

	it("refuses a value that lacks one of the four methods, with the shape message", () => {
		const result = Schema.safeParse({ getAccessToken: (): null => null, getRefreshToken: (): null => null, saveTokens: (): void => undefined });

		expect(result.success).toBe(false);
		expect(result.error?.issues.map((issue) => issue.message)).toEqual([TOKEN_PROVIDER_SHAPE_MESSAGE]);
	});

	it("refuses a value whose members are not functions", () => {
		expect(Schema.safeParse({ getAccessToken: "a", getRefreshToken: "r", saveTokens: 1, clearTokens: null }).success).toBe(false);
	});
});
