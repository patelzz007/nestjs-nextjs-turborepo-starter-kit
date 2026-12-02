// @vitest-environment node
// The browser hooks on the server: each reads its server snapshot (no window, no document), so the
// server's HTML is stable, and the synchronous viewport check assumes the narrow (mobile) layout.
import * as React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { useFullscreen } from "../use-fullscreen";
import { useMediaQuery } from "../use-media-query";
import { isMobileViewport, useIsDesktop } from "../use-mobile";
import { usePdfInlineSupport } from "../use-pdf-inline-support";

function Probe(): React.JSX.Element {
	const ref = React.useRef<HTMLDivElement>(null);
	const fullscreen = useFullscreen(ref);
	const wide = useMediaQuery("(min-width: 1px)", true);
	const desktop = useIsDesktop();
	const pdf = usePdfInlineSupport();
	return <div ref={ref}>{[fullscreen.supported, fullscreen.active, wide, desktop, pdf].map(String).join(" ")}</div>;
}

describe("browser hooks on the server", () => {
	it("render their server snapshots (inline PDF is assumed until the browser says otherwise)", () => {
		expect(renderToString(<Probe />)).toBe("<div>false false true false true</div>");
	});

	it("treats the viewport as mobile when there is no window", () => {
		expect(isMobileViewport()).toBe(true);
	});
});
