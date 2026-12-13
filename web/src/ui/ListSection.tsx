import type { ReactNode } from 'react';

/**
 * A list or a log under its heading: not a card (design system 0.24.0), but a section with the card's heading row,
 * then the rows in their own frame.
 */
export function ListSection({
	title,
	count,
	actions,
	className,
	children,
}: {
	title: ReactNode;
	count?: ReactNode;
	actions?: ReactNode;
	className?: string;
	children: ReactNode;
}) {
	return (
		<section className={className}>
			<header className="x-card-head">
				<h3>
					{title}
					{count === undefined ? null : (
						<>
							{' '}
							<span className="x-count">{count}</span>
						</>
					)}
				</h3>
				{actions === undefined ? null : <div className="x-card-actions">{actions}</div>}
			</header>
			<div className="border-line bg-raised overflow-hidden rounded-md border">{children}</div>
		</section>
	);
}
