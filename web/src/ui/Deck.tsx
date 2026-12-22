import { Film, Play } from 'lucide-react';
import { buttonProps } from 'xantoom-design/react';
import { useT } from '@/i18n';
import type { Streamer, StreamSummary } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import { resumeAt, watched } from '@/lib/progress';
import { ChatGlance } from '@/player/ChatGlance';
import { CaptureMark, RecordingFlags, WatchProgress } from './MediaStatus';
import { GameLink, Picture, PictureLink, type TileChannel, Title, WhoLink } from './Picture';
import { QuickActions, RecordingMenu } from './RecordingMenu';
import { RecordingLength, thumbnailOf } from './RecordingTile';

/** Fewer lines than this don't fill the column beside the picture. */
const CHATTY = 20;

/** Twitch draws a new picture of a broadcast every five minutes. */
export const livePicture = (login: string, at: number) =>
	`https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-1280x720.jpg?t=${Math.floor(at / 300_000)}`;

/** The one broadcast a page is about: its picture, large, and what its chat is saying. */
function Deck({
	recording,
	action,
	channel,
	own,
	title,
	game,
	gameArt,
	chat,
	...picture
}: {
	/** None yet in its first seconds: only Twitch has it. */
	recording: number | null;
	action: string;
	channel: TileChannel;
	own: boolean;
	title: string;
	game: string | null;
	gameArt: string | null;
	chat: { count: number; at: number | null };
} & Pick<Parameters<typeof Picture>[0], 'src' | 'state' | 'length' | 'progress' | 'actions'>) {
	const Heading = own ? 'h3' : 'h2';
	const t = useT();
	const opens = recording ? { recording } : { href: `https://www.twitch.tv/${channel.login}` };
	return (
		<section className="deck" data-alone={chat.count < CHATTY || !recording ? '' : undefined}>
			<Picture
				{...picture}
				opens={opens}
				channel={channel}
				own={own}
				label={title}
				fallback={<Film size={32} />}
				eager
			>
				<div className="pic-names">
					{own ? null : <WhoLink channel={channel} className="deck-who" />}
					{game ? <GameLink game={game} art={gameArt} className="deck-game" /> : null}
				</div>
				<Heading className="deck-title">
					<Title>{title}</Title>
				</Heading>
				<PictureLink opens={opens} login={channel.login} {...buttonProps({ variant: 'primary', size: 'lg' })}>
					<Play fill="currentColor" aria-hidden />
					{recording ? action : t.channel.watchOnTwitch}
				</PictureLink>
			</Picture>
			{chat.count < CHATTY || !recording ? null : (
				<ChatGlance streamId={recording} count={chat.count} at={chat.at} />
			)}
		</section>
	);
}

/** A broadcast being recorded: it plays from its beginning while the rest is still coming in. */
export function RecordingDeck({
	streamer,
	at,
	own = false,
}: {
	streamer: Streamer & { recording: NonNullable<Streamer['recording']> };
	/** When this was read. */
	at: number;
	own?: boolean;
}) {
	const t = useT();
	const { recording, live } = streamer;
	return (
		<Deck
			recording={recording.stream_id || null}
			action={t.streamers.fromStart}
			channel={{ login: streamer.login, name: streamer.display_name, avatar: streamer.avatar_url }}
			own={own}
			title={live?.title ?? ''}
			game={live?.game ?? null}
			gameArt={live?.game_art_url ?? null}
			src={livePicture(streamer.login, at)}
			state={<CaptureMark streamer={streamer} at={at} />}
			length={recording.bytes > 0 ? formatBytes(recording.bytes) : null}
			chat={{ count: recording.chat_messages, at: null }}
		/>
	);
}

/** A finished recording worth the first place: one to finish, or the latest. */
export function RecordedDeck({
	item,
	channel,
	own = false,
	now,
}: {
	item: StreamSummary;
	channel: TileChannel;
	own?: boolean;
	now: number;
}) {
	const t = useT();
	const seen = resumeAt(item);
	const progress = watched(item);
	return (
		<Deck
			recording={item.id}
			action={seen > 0 ? t.library.continue : t.library.watch}
			channel={channel}
			own={own}
			title={item.title}
			game={item.game}
			gameArt={item.game_art_url}
			src={thumbnailOf(item)}
			state={<RecordingFlags stream={item} finished={progress === 1} now={now} />}
			actions={
				<>
					<QuickActions stream={item} />
					<RecordingMenu stream={item} onPicture />
				</>
			}
			length={<RecordingLength item={item} />}
			progress={<WatchProgress value={progress} />}
			// Where it was left, or the middle: a broadcast's first and last minutes say little.
			chat={{ count: item.chat_messages, at: seen > 0 ? seen * 1000 : item.duration_ms / 2 }}
		/>
	);
}
