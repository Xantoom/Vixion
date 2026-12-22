import { Children, type ReactNode } from 'react';

/**
 * Tiles side by side, as many as fit. One, two or three share the whole width, so that none leaves a hole beside it;
 * `oneRow` keeps only what fills the line.
 */
export function Wall({ oneRow = false, children }: { oneRow?: boolean; children: ReactNode }) {
	const count = Children.toArray(children).length;
	return (
		<div className="wall-room">
			<ul className="wall" data-few={count <= 3 ? count : undefined} data-one-row={oneRow ? '' : undefined}>
				{children}
			</ul>
		</div>
	);
}
