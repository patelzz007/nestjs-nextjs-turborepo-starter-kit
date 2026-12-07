import { caughtValueMessage, CaughtValueSchema } from "@kit/core/contracts";

import type { TenantKeyManagementPort, WrappedDataKey } from "./tenant-key-management.port";

/** A stored wrapped data key, with the id that pages and swaps it. */
export interface StoredWrappedKey extends WrappedDataKey {
	readonly id: string;
}

/** What swapping one re-wrapped key in did. */
export type RewrapSwapOutcome = "swapped" | "concurrently-updated";

/** Where wrapped keys are stored. Each call is its own short transaction; KMS calls never run inside one. */
export interface WrappedKeyStore<TKey extends StoredWrappedKey> {
	/** The next page of keys NOT wrapped with `kmsKeyId`, ordered by id, after `afterId` (null: from the start). */
	listNotWrappedWith(kmsKeyId: string, afterId: string | null, pageSize: number): Promise<readonly TKey[]>;
	/** Compare-and-swap `key`'s wrapped form for `next`; `concurrently-updated` when another process changed it first. */
	swap(key: TKey, next: WrappedDataKey): Promise<RewrapSwapOutcome>;
}

/** A key that could not be re-wrapped, reported rather than skipped silently. */
export interface RewrapFailure<TKey extends StoredWrappedKey> {
	readonly key: TKey;
	readonly reason: string;
}

export interface RewrapSummary<TKey extends StoredWrappedKey> {
	readonly targetKmsKeyId: string;
	readonly rewrapped: number;
	/** Keys another process re-wrapped between our read and our write (compare-and-swap lost). */
	readonly concurrentlyUpdated: number;
	readonly failures: readonly RewrapFailure<TKey>[];
}

/** What one key's re-wrap came to. */
type RewrapOne<TKey extends StoredWrappedKey> = RewrapSwapOutcome | RewrapFailure<TKey>;

/**
 * Re-wraps every data key that is not wrapped with the provider's CURRENT key-encryption key (after a KEK rotation).
 * Each key is unwrapped and re-wrapped outside any transaction, then swapped in by compare-and-swap. A key that
 * cannot be unwrapped is reported in `failures`, never thrown: one unreadable key must not stop the others.
 *
 * **How to use:** `const summary = await rewrapDataKeys(kms, prismaWrappedKeyStore, 100)`.
 * **Where to use:** the re-wrap command run after a KEK rotation.
 * **Design:** a use-case function over two ports (Dependency Inversion); keyset paging; optimistic concurrency
 * (compare-and-swap) instead of long transactions.
 */
export async function rewrapDataKeys<TKey extends StoredWrappedKey>(
	kms: TenantKeyManagementPort,
	store: WrappedKeyStore<TKey>,
	pageSize: number,
): Promise<RewrapSummary<TKey>> {
	const targetKmsKeyId: string = kms.currentKeyId();
	const failures: RewrapFailure<TKey>[] = [];
	let rewrapped = 0;
	let concurrentlyUpdated = 0;
	let afterId: string | null = null;
	for (;;) {
		const page: readonly TKey[] = await store.listNotWrappedWith(targetKmsKeyId, afterId, pageSize);
		for (const key of page) {
			const outcome: RewrapOne<TKey> = await rewrapOne(kms, store, key);
			if (outcome === "swapped") {
				rewrapped += 1;
			} else if (outcome === "concurrently-updated") {
				concurrentlyUpdated += 1;
			} else {
				failures.push(outcome);
			}
		}
		const last: TKey | undefined = page.at(-1);
		if (last === undefined || page.length < pageSize) {
			return { targetKmsKeyId, rewrapped, concurrentlyUpdated, failures };
		}
		afterId = last.id;
	}
}

/**
 * One key: unwrap, wrap with the current KEK, compare-and-swap — or a reported failure.
 *
 * **Design:** the per-item step (errors become values, so the batch continues).
 */
async function rewrapOne<TKey extends StoredWrappedKey>(kms: TenantKeyManagementPort, store: WrappedKeyStore<TKey>, key: TKey): Promise<RewrapOne<TKey>> {
	let next: WrappedDataKey;
	try {
		next = await kms.wrapDataKey(await kms.unwrapDataKey(key));
	} catch (error) {
		return { key, reason: caughtValueMessage(CaughtValueSchema.safeParse(error).data) };
	}
	return store.swap(key, next);
}
