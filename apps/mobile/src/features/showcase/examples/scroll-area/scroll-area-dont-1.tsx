import { ScrollArea } from "@workspace/ui-native/components/scroll-area";
import { Image } from "expo-image";
import * as React from "react";

const PHOTOGRAPHERS: readonly string[] = ["Ornella Binni", "Tom Byrom", "Vladimir Malyavko", "Anna Auza", "Joel Filipe"];

/** Two photos from each photographer, in turn. */
const PHOTOS: readonly { readonly id: string; readonly by: string; readonly uri: string }[] = [...PHOTOGRAPHERS, ...PHOTOGRAPHERS].map((by: string, index: number) => ({
	id: `photo-${String(index)}`,
	by,
	uri: `https://picsum.photos/seed/showcase-${String(index)}/300/400`,
}));

export function ScrollAreaDont1Example(): React.JSX.Element {
	return (
		<ScrollArea showScrollbar={false} accessibilityLabel="Photos" className="h-24" contentClassName="gap-3">
			{PHOTOS.map((photo): React.JSX.Element => (
				<Image key={photo.id} source={photo.uri} accessibilityLabel={`Photo by ${photo.by}`} contentFit="cover" className="aspect-video w-full rounded-lg" />
			))}
		</ScrollArea>
	);
}
