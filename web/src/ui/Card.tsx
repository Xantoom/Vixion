import type { ReactNode } from 'react';
import { Card as DsCard } from 'xantoom-design/react';

/** A titled block of an administration page (the design system's card): a head with a count and actions, then content. */
export function Card({
	title,
	count,
	actions,
	children,
	flush = false,
	className,
}: {
	title: ReactNode;
	count?: number;
	actions?: ReactNode;
	children: ReactNode;
	/** Content touches the edges (tables, lists, consoles). */
	flush?: boolean;
	className?: string;
}) {
	return (
		<DsCard title={title} count={count} actions={actions} level={2} flush={flush} className={className}>
			{children}
		</DsCard>
	);
}
