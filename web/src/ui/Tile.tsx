import { type ReactNode, useState } from 'react';

/**
 * A picture that opens something, with a line or two under it: the wall of streams and recordings. What is
 * worth knowing at a glance sits on the picture (`TileMark`); the rest waits in the tooltip or behind the link.
 */
export function Tile({
	src,
	fallback,
	priority = 'lazy',
	marks,
	children,
}: {
	src: string | null;
	/** Shown when there is no picture, or it fails to load. */
	fallback: ReactNode;
	priority?: 'high' | 'auto' | 'lazy';
	marks?: ReactNode;
	/** The words under the picture. The one link in them (`tile-link`) covers the whole tile. */
	children: ReactNode;
}) {
	const [failed, setFailed] = useState<string | null>(null);
	return (
		<article className="tile">
			<div className="tile-picture">
				{src && failed !== src ? (
					<img
						src={src}
						alt=""
						width={640}
						height={360}
						loading={priority === 'lazy' ? 'lazy' : 'eager'}
						fetchPriority={priority === 'high' ? 'high' : 'auto'}
						referrerPolicy="no-referrer"
						onError={() => {
							setFailed(src);
						}}
					/>
				) : (
					fallback
				)}
				{marks}
			</div>
			{children}
		</article>
	);
}

/** A mark on a picture's lower corner: white on black, readable over any frame. */
export function TileMark({ end = false, children }: { end?: boolean; children: ReactNode }) {
	return (
		<span className="tile-mark" data-end={end ? '' : undefined}>
			{children}
		</span>
	);
}
