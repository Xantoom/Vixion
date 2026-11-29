import type { SVGProps } from 'react';

/** "As the device says": the design system's system-theme icon, a circle half filled (never a monitor). */
export function SystemIcon({ size = 24, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
			{...props}
		>
			<circle cx="12" cy="12" r="9" />
			<path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" />
		</svg>
	);
}
