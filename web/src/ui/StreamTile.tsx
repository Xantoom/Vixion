import { Link } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useT } from '@/i18n';
import { shortTitle, titleParts } from '@/lib/streamTitle';
import { boxArt } from '@/lib/twitch';
import { Avatar } from './Avatar';

/** What a tile says of the channel behind the picture. */
export interface TileChannel {
	login: string;
	name: string;
	avatar: string | null;
	live?: boolean | undefined;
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
	children,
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
	/** Large: the one that opens a wall, or one of the few in it. */
	lead?: boolean;
	/** More about it, under the category. */
	children?: ReactNode;
	eager?: boolean;
}) {
	const t = useT();
	const [failed, setFailed] = useState<string | null>(null);
	const label = title || (recording ? t.stream.untitled : channel.name);
	const cover = game ? (gameArt ?? boxArt(game, 144)) : undefined;
	const open = (props: { className: string; 'aria-hidden'?: true; tabIndex?: number }, children?: ReactNode) =>
		recording ? (
			<Link to="/$login/$id" params={{ login: channel.login, id: String(recording) }} {...props}>
				{children}
			</Link>
		) : (
			<Link to="/$login" params={{ login: channel.login }} {...props}>
				{children}
			</Link>
		);
	return (
		<article className="tile" data-lead={lead ? '' : undefined}>
			{open(
				{ className: 'tile-picture' },
				<>
					<span className="sr-only">{label} </span>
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
				</>,
			)}
			<div className="tile-words">
				<Avatar
					src={channel.avatar}
					name={channel.name}
					size={lead ? 64 : 36}
					live={channel.live}
					className="tile-face"
				/>
				<div className="tile-text">
					<h3 className="tile-title">
						{/* The words open the same page, for the mouse only: the picture is the link one tabs to. */}
						{open({ className: 'tile-link', 'aria-hidden': true, tabIndex: -1 })}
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
					{children}
				</div>
				{lead && cover ? <img className="tile-cover" src={cover} alt="" width={144} height={192} /> : null}
			</div>
		</article>
	);
}

/** A mark on a picture's lower corner: white on black, readable over any frame. Its tooltip says what it means. */
export function TileMark({
	end = false,
	tip,
	detail,
	children,
}: {
	end?: boolean;
	tip: string;
	detail?: string | undefined;
	children: ReactNode;
}) {
	return (
		<span className="tile-mark" data-end={end ? '' : undefined} data-tip={tip} data-tip-sub={detail}>
			{children}
		</span>
	);
}
