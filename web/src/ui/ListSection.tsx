import type { ReactNode } from 'react';

/** A top-level directory or ranking, with its count next to the heading. */
export function ListSection({
	title,
	count,
	actions,
	className,
	unframed,
	children,
}: {
	title: ReactNode;
	count?: ReactNode;
	actions?: ReactNode;
	className?: string;
	unframed?: boolean;
	children: ReactNode;
}) {
	return (
		<section className={className}>
			<header className="x-card-head mb-3">
				<h2 className="[overflow-wrap:anywhere]">
					{title}
					{count === undefined ? null : (
						<>
							{' '}
							<span className="x-count">{count}</span>
						</>
					)}
				</h2>
				{actions === undefined ? null : <div className="x-card-actions">{actions}</div>}
			</header>
			{unframed ? (
				children
			) : (
				<div className="border-line bg-raised overflow-hidden rounded-md border">{children}</div>
			)}
		</section>
	);
}
