import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import * as React from "react";

import { SignaturePad, signatureToSvg, useSignatureHistory, type SignatureStroke } from "../signature-pad";

const DOT: SignatureStroke = [{ x: 0.5, y: 0.5 }];

describe("signature edges", () => {
	it("writes an SVG with the default stroke width, leaving out a stroke with no points", () => {
		const svg = signatureToSvg([DOT, []], { width: 100, height: 50, color: "#111827" });

		expect(svg).toContain('stroke="#111827" stroke-width="2.5"');
		expect(svg.match(/<path /gu)).toHaveLength(1);
	});

	it("undoes and redoes nothing when there is nothing to undo or redo, and clears an empty pad without a step", async () => {
		const { result } = await renderHook(() => useSignatureHistory());
		const before = result.current;

		await act((): void => {
			result.current.undo();
			result.current.redo();
			result.current.clear();
		});

		expect(result.current.strokes).toBe(before.strokes);
		expect([result.current.canUndo, result.current.canRedo]).toEqual([false, false]);
	});
});

describe("SignaturePad edges", () => {
	it("names a single stroke in the singular, keeps the gesture, and ignores a lift or a move with no stroke started", async () => {
		const onChange = jest.fn();
		await render(<SignaturePad strokes={[DOT]} onChange={onChange} testID="pad" />);
		const pad = screen.getByTestId("pad");

		expect(pad).toHaveProp("accessibilityLabel", "Signature, 1 stroke");
		await fireEvent(pad, "responderMove", { nativeEvent: { locationX: 10, locationY: 10 } });
		await fireEvent(pad, "responderRelease");
		await fireEvent(pad, "responderTerminationRequest");
		expect(onChange).not.toHaveBeenCalled();
	});

	it("takes no ink while disabled, and draws an invalid pad with the error colour", async () => {
		const onChange = jest.fn();
		const view = await render(<SignaturePad strokes={[]} onChange={onChange} disabled testID="pad" />);
		await fireEvent(screen.getByTestId("pad"), "responderGrant", { nativeEvent: { locationX: 1, locationY: 1 } });
		await fireEvent(screen.getByTestId("pad"), "responderRelease");
		expect(onChange).not.toHaveBeenCalled();

		await view.rerender(<SignaturePad strokes={[]} onChange={onChange} invalid testID="pad" />);
		expect(screen.getByTestId("pad")).toHaveProp("className", expect.stringContaining("destructive"));
	});
});
