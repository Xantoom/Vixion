import { Link } from '@tanstack/react-router';
import { ExternalLink, Play } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useT } from '@/i18n';
import { shortTitle, titleParts } from '@/lib/streamTitle';
import { boxArt } from '@/lib/twitch';
import { Avatar } from './Avatar';
import { travel } from './travel';

/** The channel a picture belongs to. */
export interface TileChannel {
	login: string;
	name: string;
	avatar?: string | null;
}

/** What a picture opens: its channel, a recording, a page of Twitch, or nothing. */
export type PictureTarget = 'channel' | 'nothing' | { recording: number; hash?: string } | { href: string };

/** The link of a picture or of its main button: a recording starts playing by itself. */
export function PictureLink({
	opens,
	login,
	children,
	...props
}: {
	opens: Exclude<PictureTarget, 'nothing'>;
	login: string;
	children?: ReactNode;
	className: string;
	'aria-label'?: string;
	'aria-hidden'?: true;
	tabIndex?: number | undefined;
}) {
	if (opens === 'channel')
		return (
			<Link to="/$login" params={{ login }} viewTransition {...props}>
				{children}
			</Link>
		);
	if ('href' in opens)
		return (
			<a href={opens.href} target="_blank" rel="noreferrer" {...props}>
				{children}
			</a>
		);
	return (
		<Link
			to="/$login/$id"
			params={{ login, id: String(opens.recording) }}
			hash={opens.hash ?? ''}
			state={{ play: !opens.hash }}
			viewTransition
			onClick={travel('film')}
			{...props}
		>
			{children}
		</Link>
	);
}

/**
 * A broadcast's picture. Whatever the page, each thing has its corner: its state at the top left, what can be done
 * at the top right, whose it is at the bottom left, its length at the bottom right, and how far it was watched along
 * the lower edge. Pointing at it or tabbing into it always shows the same: a play button, the actions, the category.
 */
export function Picture({
	opens,
	channel,
	own = false,
	label,
	src,
	fallback,
	eager = false,
	state,
	game,
	gameArt,
	actions,
	length,
	progress,
	children,
}: {
	opens: PictureTarget;
	channel: TileChannel;
	/** On its channel's page, which already names it. */
	own?: boolean;
	/** The title, for those who don't see the picture. */
	label: string;
	src: string | null;
	/** Shown when there is no picture, or it fails to load. */
	fallback: ReactNode;
	eager?: boolean;
	state?: ReactNode;
	game?: string | null;
	gameArt?: string | null;
	actions?: ReactNode;
	length?: ReactNode;
	progress?: ReactNode;
	/** The words of a large picture, which then names the channel itself. */
	children?: ReactNode;
}) {
	const [failed, setFailed] = useState<string | null>(null);
	const away = typeof opens === 'object' && 'href' in opens;
	return (
		<div className="pic" data-large={children ? '' : undefined}>
			{src && failed !== src ? (
				<img
					className="pic-image"
					src={src}
					alt=""
					width={1280}
					height={720}
					loading={eager ? 'eager' : 'lazy'}
					decoding="async"
					referrerPolicy="no-referrer"
					onError={() => {
						setFailed(src);
					}}
				/>
			) : (
				<span className="pic-none" aria-hidden>
					{fallback}
				</span>
			)}
			{opens === 'nothing' ? null : (
				<>
					{/* A large picture has its own button, which is the link one tabs to. */}
					<PictureLink
						opens={opens}
						login={channel.login}
						className="pic-open"
						{...(children ? { 'aria-hidden': true, tabIndex: -1 } : { 'aria-label': label })}
					/>
					{children ? null : (
						<span className="pic-go" aria-hidden>
							{away ? <ExternalLink /> : <Play fill="currentColor" />}
						</span>
					)}
				</>
			)}
			<div className="pic-state">
				{state}
				{game && !children ? <GameLink game={game} art={gameArt ?? null} className="pic-game" /> : null}
			</div>
			{actions ? <div className="pic-actions">{actions}</div> : null}
			{own || children ? null : <WhoLink channel={channel} className="pic-who" />}
			{length ? <div className="pic-length">{length}</div> : null}
			{children ? <div className="pic-words">{children}</div> : null}
			{progress}
		</div>
	);
}

/** A channel's picture and name, on one of its broadcasts. */
export function WhoLink({ channel, className }: { channel: TileChannel; className: string }) {
	return (
		<Link
			to="/$login"
			params={{ login: channel.login }}
			className={className}
			viewTransition
			onClick={travel('face')}
		>
			<Avatar src={channel.avatar} name={channel.name} size={28} />
			<span>{channel.name}</span>
		</Link>
	);
}

/** A category, with its cover: everything recorded in it. */
export function GameLink({ game, art, className }: { game: string; art: string | null; className: string }) {
	return (
		<Link
			to="/-/library"
			search={{ game }}
			className={className}
			data-tip={game}
			data-tip-poster={art ?? boxArt(game, 144)}
		>
			<img src={art ?? boxArt(game, 72)} alt="" loading="lazy" referrerPolicy="no-referrer" />
			<span>{game}</span>
		</Link>
	);
}

/** A title as it reads best, where every mention opens that channel's page. */
export function Title({ children }: { children: string }) {
	const t = useT();
	return titleParts(shortTitle(children || t.stream.untitled)).map((part) =>
		part.login ? (
			<Link key={part.at} to="/$login" params={{ login: part.login }} className="mention">
				{part.text}
			</Link>
		) : (
			part.text
		),
	);
}

/** A few words in a picture's corner, readable over any frame. */
export function PicMark({
	tone,
	tip,
	detail,
	children,
}: {
	tone?: 'live' | 'warning' | 'danger' | undefined;
	tip?: string;
	detail?: string;
	children: ReactNode;
}) {
	return (
		<span className="pic-mark" data-tone={tone} data-tip={tip} data-tip-sub={detail}>
			{children}
		</span>
	);
}
