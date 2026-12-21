import { Link } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useT } from '@/i18n';
import { shortTitle, titleParts } from '@/lib/streamTitle';
import { boxArt } from '@/lib/twitch';

/** The channel a tile belongs to. */
export interface TileChannel {
	login: string;
	name: string;
}

/** What a tile opens: its channel, a recording, a page of Twitch, or nothing. */
export type TileTarget = 'channel' | 'nothing' | { recording: number; hash?: string } | { href: string };

/** Choosing several tiles: whether this one is, and changing that. */
export interface Choice {
	chosen: boolean;
	toggle: () => void;
}

/**
 * A broadcast, live or recorded: its picture, then its title, channel and category. The picture and the title open
 * it; the channel, the category and every mention in the title open their own page.
 */
export function StreamTile({
	opens,
	channel,
	own = false,
	title,
	game,
	gameArt,
	note,
	flags,
	menu,
	choice,
	src,
	fallback,
	marks,
	layout = 'under',
	eager = false,
}: {
	opens: TileTarget;
	channel: TileChannel;
	/** On its channel's page, which already names it. */
	own?: boolean;
	title: string;
	game: string | null;
	gameArt: string | null;
	/** Beside the channel's name: when it was. */
	note?: ReactNode;
	/** What sets it apart: expiring, kept, seen. */
	flags?: ReactNode;
	/** The button that opens its actions. */
	menu?: ReactNode;
	choice?: Choice | null | undefined;
	src: string | null;
	/** Shown when there is no picture, or it fails to load. */
	fallback: ReactNode;
	marks?: ReactNode;
	/** Where the words stand: under the picture or at its side. */
	layout?: 'under' | 'beside';
	eager?: boolean;
}) {
	const t = useT();
	const [failed, setFailed] = useState<string | null>(null);
	const label = title || (opens === 'channel' ? channel.name : t.stream.untitled);
	const open = (props: { className: string; 'aria-hidden'?: true; tabIndex?: number }, children?: ReactNode) =>
		opens === 'nothing' ? (
			children ? (
				<div className={props.className}>{children}</div>
			) : null
		) : opens === 'channel' ? (
			<Link to="/$login" params={{ login: channel.login }} {...props}>
				{children}
			</Link>
		) : 'href' in opens ? (
			<a href={opens.href} target="_blank" rel="noreferrer" {...props}>
				{children}
			</a>
		) : (
			<Link
				to="/$login/$id"
				params={{ login: channel.login, id: String(opens.recording) }}
				hash={opens.hash ?? ''}
				{...props}
			>
				{children}
			</Link>
		);
	return (
		<article className="tile" data-layout={layout} data-chosen={choice?.chosen ? '' : undefined}>
			{choice ? (
				<label className="tile-choice">
					<input
						type="checkbox"
						className="x-checkbox"
						aria-label={t.selection.item(label)}
						checked={choice.chosen}
						onChange={choice.toggle}
					/>
				</label>
			) : null}
			{open(
				{ className: 'tile-picture', ...(choice ? { tabIndex: -1 } : {}) },
				<>
					<span className="sr-only">{label} </span>
					{src && failed !== src ? (
						<img
							src={src}
							alt=""
							width={640}
							height={360}
							loading={eager ? 'eager' : 'lazy'}
							decoding="async"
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
			<div className="tile-words" inert={!!choice}>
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
					{own && !note ? null : (
						<p className="tile-line">
							{own ? null : (
								<Link to="/$login" params={{ login: channel.login }} className="tile-inner tile-name">
									{channel.name}
								</Link>
							)}
							{note ? <span className="tile-note">{note}</span> : null}
						</p>
					)}
					{game ? (
						<p className="tile-line">
							<Link
								to="/-/library"
								search={{ game }}
								className="tile-inner tile-game"
								data-tip={game}
								data-tip-poster={gameArt ?? boxArt(game, 144)}
							>
								{game}
							</Link>
						</p>
					) : null}
					{flags}
				</div>
				{menu ? <div className="tile-menu">{menu}</div> : null}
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
