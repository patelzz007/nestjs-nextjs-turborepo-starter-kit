// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ApiDownloadError } from "@workspace/client/lib/api/download";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { settleFailedSubmit, useFormSubmitHandler } from "@/components/common/form-fields";

const REFUSED = new ApiError({ message: "That key is taken", error: "CONFLICT", statusCode: 409 });

/** A submit whose save the API refused: TanStack Form rethrows it after marking the submit unsuccessful. */
function refuse(): Promise<void> {
	return Promise.reject(REFUSED);
}

/** A form whose submit runs `submit`, as the admin's forms wire TanStack Form's `handleSubmit`. */
function SubmitForm({ submit }: { readonly submit: () => Promise<void> }): React.JSX.Element {
	const handleSubmit = useFormSubmitHandler(submit);
	return (
		<form onSubmit={handleSubmit}>
			<button type="submit">Save</button>
		</form>
	);
}

/** Lets the queued microtasks (a rejected submit's `.catch`, then a re-raised defect) run. */
async function settle(): Promise<void> {
	await Promise.resolve();
	await Promise.resolve();
}

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("useFormSubmitHandler", () => {
	it("keeps the browser from submitting and hands the submit to the form", () => {
		const submit = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
		render(<SubmitForm submit={submit} />);

		const event = new Event("submit", { bubbles: true, cancelable: true });
		screen.getByRole("button", { name: "Save" }).closest("form")?.dispatchEvent(event);

		expect(event.defaultPrevented).toBe(true);
		expect(submit).toHaveBeenCalledTimes(1);
	});

	// Regression: TanStack Form rethrows a failed onSubmit, and `void submit()` turned every refused save
	// (already toasted by its mutation's onError) into an unhandled promise rejection.
	it("ends a save the API refused without an unhandled rejection", async () => {
		const unhandled = vi.fn<(reason: Error) => void>();
		process.on("unhandledRejection", unhandled);
		render(<SubmitForm submit={refuse} />);

		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		await settle();
		await new Promise<void>((resolve): void => {
			setTimeout(resolve, 0);
		});

		process.off("unhandledRejection", unhandled);
		expect(unhandled).not.toHaveBeenCalled();
	});
});

describe("settleFailedSubmit", () => {
	it("stops API and download failures: their mutation already told the person", async () => {
		const queued = vi.spyOn(globalThis, "queueMicrotask");

		settleFailedSubmit(REFUSED);
		settleFailedSubmit(new ApiDownloadError({ code: "NETWORK_ERROR", statusCode: 0, message: "Offline" }));
		await settle();

		expect(queued).not.toHaveBeenCalled();
	});

	it("raises anything else again, so a defect still surfaces", () => {
		const queued = vi.spyOn(globalThis, "queueMicrotask").mockImplementation((): void => undefined);
		const defect = new TypeError("Cannot read properties of undefined");

		settleFailedSubmit(defect);

		const [raise] = queued.mock.lastCall ?? [];
		expect(raise).toBeTypeOf("function");
		expect((): void => {
			raise?.();
		}).toThrow(defect);
	});
});
