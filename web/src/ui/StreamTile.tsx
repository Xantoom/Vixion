import { Link } from '@tanstack/react-router';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { useT } from '@/i18n';
import { shortTitle, titleParts } from '@/lib/streamTitle';
import { boxArt } from '@/lib/twitch';
import { Avatar } from './Avatar';

/** What a tile says of the channel behind the picture. */
export interface TileChannel {
	login: string;
	name: string;
	avatar: string | null;
	/** Chosen on Twitch, `#RRGGBB`. */
	color: string | null;
}

/**
 * A channel's own colour for the `tinted` class (theme.css), which keeps it readable in both themes. A channel
 * that chose none always gets the same hue, drawn from its login.
 */
export function channelTint({ login, color }: Pick<TileChannel, 'login' | 'color'>): CSSProperties {
	if (color) return { '--channel': color } as CSSProperties;
	let hue = 0;
	for (const letter of login) hue = (hue * 31 + letter.charCodeAt(0)) % 360;
	return { '--channel-hue': hue } as CSSProperties;
}

/**
 * A broadcast, live or recorded: its picture, then its title, channel and category. The picture and the title open
 * it; the channel, the category and every mention in the title open their own page.
 */
export function StreamTile({
	recording,
	channel,
	title,
	game,
	gameArt,
	note,
	src,
	fallback,
	marks,
	lead = false,
	eager = false,
}: {
	/** The recording it opens; a live broadcast opens its channel. */
	recording?: number;
	channel: TileChannel;
	title: string;
	game: string | null;
	gameArt: string | null;
	/** Beside the channel's name: when it was. */
	note?: ReactNode;
	src: string | null;
	/** Shown when there is no picture, or it fails to load. */
	fallback: ReactNode;
	marks?: ReactNode;
	/** The large one that opens a wall. */
	lead?: boolean;
	eager?: boolean;
}) {
	const t = useT();
	const [failed, setFailed] = useState<string | null>(null);
	const label = title || (recording ? t.stream.untitled : channel.name);
	const cover = game ? (gameArt ?? boxArt(game, 144)) : undefined;
	const open = { className: 'tile-link', 'aria-label': label };
	return (
		<article className="tile tinted" data-lead={lead ? '' : undefined} style={channelTint(channel)}>
			<div className="tile-picture">
				{src && failed !== src ? (
					<img
						src={src}
						alt=""
						width={640}
						height={360}
						loading={eager ? 'eager' : 'lazy'}
						fetchPriority={lead ? 'high' : 'auto'}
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
			<div className="tile-words">
				<Avatar src={channel.avatar} name={channel.name} size={lead ? 48 : 36} className="tile-face" />
				<div className="tile-text">
					<h3 className="tile-title">
						{recording ? (
							<Link to="/$login/$id" params={{ login: channel.login, id: String(recording) }} {...open} />
						) : (
							<Link to="/$login" params={{ login: channel.login }} {...open} />
						)}
						{titleParts(shortTitle(label)).map((part) =>
							part.login ? (
								<Link
									key={part.at}
									to="/$login"
									params={{ login: part.login }}
									className="tile-inner tile-mention"
								>
									{part.text}
								</Link>
							) : (
								part.text
							),
						)}
					</h3>
					<p className="tile-line">
						<Link to="/$login" params={{ login: channel.login }} className="tile-inner tile-name">
							{channel.name}
						</Link>
						{note ? <span className="tile-note">{note}</span> : null}
					</p>
					{game ? (
						<p className="tile-line">
							<Link
								to="/-/library"
								search={{ game }}
								className="tile-inner tile-game"
								data-tip={lead ? undefined : game}
								data-tip-poster={lead ? undefined : cover}
							>
								{game}
							</Link>
						</p>
					) : null}
				</div>
				{lead && cover ? <img className="tile-cover" src={cover} alt="" width={144} height={192} /> : null}
			</div>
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
