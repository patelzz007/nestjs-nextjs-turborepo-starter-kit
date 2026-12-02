// What a dragging view answers when a scrolling parent asks to take its touch. The test library's `fireEvent`
// types every handler's answer as nothing, so the answer is read from the view's own responder handler, checked to
// be one that answers yes or no.
import { z } from "zod";

const TerminationRequestSchema = z.object({ onResponderTerminationRequest: z.function({ input: [], output: z.boolean() }) });

/** Asks a view's responder to give up its touch, as a scroll view would, and returns whether it lets go. */
export function answerToTerminationRequest(element: { readonly props: object }): boolean {
	return TerminationRequestSchema.parse(element.props).onResponderTerminationRequest();
}
