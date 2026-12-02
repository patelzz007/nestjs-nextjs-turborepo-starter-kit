// @vitest-environment jsdom
// useObservable renders the initial value on the server, follows each emission on the client (a source that emits on
// subscribe included), keeps the last value once the source completes, and unsubscribes when the component goes.
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { BehaviorSubject, Observable, Subject } from "rxjs";
import { afterEach, describe, expect, it } from "vitest";

import { useObservable } from "../use-observable";

afterEach((): void => {
	cleanup();
});

interface ReaderProps {
	readonly source: Observable<string>;
}

function Reader({ source }: ReaderProps): React.JSX.Element {
	return <p>{useObservable(source, "initial")}</p>;
}

describe("useObservable", () => {
	it("renders the initial value on the server", () => {
		expect(renderToString(<Reader source={new BehaviorSubject("live")} />)).toContain("initial");
	});

	it("takes a value the source emits on subscribe, then each later one", () => {
		const subject = new BehaviorSubject("first");
		const { result } = renderHook(() => useObservable(subject, "initial"));
		expect(result.current).toBe("first");

		act((): void => {
			subject.next("second");
		});

		expect(result.current).toBe("second");
	});

	it("keeps the last value once the source completes", () => {
		const subject = new Subject<string>();
		render(<Reader source={subject} />);

		act((): void => {
			subject.next("final");
			subject.complete();
		});

		expect(screen.getByText("final")).toBeTruthy();
	});

	it("unsubscribes when the component unmounts", () => {
		let active = 0;
		const source = new Observable<string>((subscriber): (() => void) => {
			active += 1;
			subscriber.next("on");
			return (): void => {
				active -= 1;
			};
		});
		const { unmount } = render(<Reader source={source} />);
		expect(active).toBe(1);

		unmount();

		expect(active).toBe(0);
	});
});
