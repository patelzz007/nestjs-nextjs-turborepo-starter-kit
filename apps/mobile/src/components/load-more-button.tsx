import { Button, type ButtonProps } from "@workspace/ui-native/components/button";
import * as React from "react";

export interface LoadMoreButtonProps<TCursor> extends Omit<ButtonProps, "onPress"> {
	/** Where the next page starts: a keyset cursor or a page number. */
	readonly cursor: TCursor;
	readonly onLoadMore: (cursor: TCursor) => void;
}

/**
 * "Load more" under a paged list. A list renders it only when there is a next
 * page, and it hands that page's cursor back, so no caller re-checks for one.
 */
export function LoadMoreButton<TCursor>({ cursor, onLoadMore, ...button }: LoadMoreButtonProps<TCursor>): React.JSX.Element {
	const press = React.useCallback((): void => {
		onLoadMore(cursor);
	}, [cursor, onLoadMore]);
	return <Button variant="outline" {...button} onPress={press} />;
}
