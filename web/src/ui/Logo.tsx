import { Brand } from 'xantoom-design/react';

/**
 * Vixion's mark, from the design system's logos: a V in a ring that runs back to the red dot of a recording, for
 * "watches it, records it". Decorative beside the app's name.
 */
export function Logo({ size = 28, className }: { size?: number; className?: string }) {
	return <Brand name="vixion" size={size} className={className} />;
}
