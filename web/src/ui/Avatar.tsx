import { Avatar as DsAvatar } from 'xantoom-design/react';
import { useT } from '@/i18n';

/** Below this the badge would be wider than the picture: the ring says it alone. */
const BADGE_FITS = 48;

/** A channel's picture, or its initial when there is none (the design system's avatar). */
export function Avatar({
	src,
	name,
	size = 40,
	live = false,
	recording = false,
	className = '',
}: {
	src: string | null | undefined;
	name: string;
	/** In CSS pixels; follows the text size. */
	size?: number;
	/** On air: a red ring around it and, when there is room, « Live » over its lower edge, as on Twitch. */
	live?: boolean | undefined;
	/** Being recorded right now: the same ring, with « REC ». */
	recording?: boolean;
	className?: string;
}) {
	const t = useT();
	const picture = (
		<DsAvatar src={src} name={name} size={`${size / 16}rem`} className={live || recording ? '' : className} />
	);
	if (!live && !recording) return picture;
	return (
		<span className={`on-air ${className}`}>
			{picture}
			<span className={size >= BADGE_FITS ? 'on-air-badge' : 'sr-only'}>
				{recording ? t.streamers.rec : t.streamers.onAir}
			</span>
		</span>
	);
}
