import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { forwardParsed } from "@/lib/forward-parsed";

const ViewSchema = z.enum(["board", "list"]);

describe("forwardParsed", () => {
	it("forwards a value the schema reads, typed", () => {
		const onParsed = vi.fn<(view: z.output<typeof ViewSchema>) => void>();

		forwardParsed(ViewSchema, "list", onParsed);

		expect(onParsed).toHaveBeenCalledExactlyOnceWith("list");
	});

	it("drops a value the schema refuses, a missing one and a cleared one", () => {
		const onParsed = vi.fn<(view: z.output<typeof ViewSchema>) => void>();

		forwardParsed(ViewSchema, "calendar", onParsed);
		forwardParsed(ViewSchema, undefined, onParsed);
		forwardParsed(ViewSchema, null, onParsed);

		expect(onParsed).not.toHaveBeenCalled();
	});
});
