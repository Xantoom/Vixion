import { Children, type ReactNode } from 'react';

/**
 * Tiles side by side, as many as fit. One, two or three share the whole width, so that none leaves a hole beside it.
 */
export function Wall({ children }: { children: ReactNode }) {
	const count = Children.toArray(children).length;
	return (
		<div className="wall-room">
			<ul className="wall" data-few={count <= 3 ? count : undefined}>
				{children}
			</ul>
		</div>
	);
}
