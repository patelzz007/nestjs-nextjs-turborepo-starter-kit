import { randomInt } from "node:crypto";

/** The backup-code alphabet by default: no 0/O, 1/I/L, so a code read off paper is never ambiguous. */
export const DEFAULT_BACKUP_CODE_CHARSET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** Characters per backup code by default (about 79 bits from the default alphabet). */
export const DEFAULT_BACKUP_CODE_LENGTH = 16;
/** Codes per set by default. */
export const DEFAULT_BACKUP_CODE_COUNT = 10;

/** The shape of a backup-code set. */
export interface BackupCodeOptions {
	readonly count?: number;
	readonly length?: number;
	readonly charset?: string;
}

/**
 * One-time backup codes: a set is shown once at enrolment (or rotation), each code is stored hashed and works once.
 *
 * **How to use:** `const codes = new BackupCodeGenerator().generate();` — show them, store `hasher.hash(code)` for each.
 * **Where to use:** two-factor enrolment and recovery.
 * **Design:** SRP — generation only (storage and single use are the product's); OCP — the shape is options.
 */
export class BackupCodeGenerator {
	private readonly _count: number;
	private readonly _length: number;
	private readonly _charset: string;

	/**
	 * Keeps the set's shape.
	 *
	 * **How to use:** `new BackupCodeGenerator({ count: 8 })`.
	 * **Where to use:** once per process.
	 * **Design:** OCP — every value has a default.
	 */
	public constructor(options: BackupCodeOptions = {}) {
		this._count = options.count ?? DEFAULT_BACKUP_CODE_COUNT;
		this._length = options.length ?? DEFAULT_BACKUP_CODE_LENGTH;
		this._charset = options.charset ?? DEFAULT_BACKUP_CODE_CHARSET;
	}

	/**
	 * A fresh set of uniformly random codes (`randomInt` avoids modulo bias).
	 *
	 * **How to use:** `generator.generate()`.
	 * **Where to use:** enrolment and rotation.
	 * **Design:** SRP — one set.
	 */
	public generate(): string[] {
		return Array.from({ length: this._count }, (): string =>
			Array.from({ length: this._length }, (): string => this._charset.charAt(randomInt(0, this._charset.length))).join(""),
		);
	}
}
