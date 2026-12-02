// jsdom has no ResizeObserver, yet Base UI's popups and scroll areas, and the kit's own measuring parts, construct
// one. The testing helpers stub the global with this one class instead of each keeping a copy.

/** A ResizeObserver that observes nothing: jsdom lays nothing out, so there is never a size to report. */
export class ResizeObserverStub {
	public observe(): void {
		return;
	}

	public unobserve(): void {
		return;
	}

	public disconnect(): void {
		return;
	}
}
