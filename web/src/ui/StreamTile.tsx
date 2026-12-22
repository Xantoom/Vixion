import type { ComponentProps, ReactNode } from 'react';
import { useT } from '@/i18n';
import { Picture, PictureLink, Title } from './Picture';

/** Choosing several tiles: whether this one is, and changing that. */
export interface Choice {
	chosen: boolean;
	toggle: () => void;
}

/** A broadcast among others, live or recorded: its picture, then its title and one line about it. */
export function StreamTile({
	title,
	note,
	menu,
	choice,
	...picture
}: Omit<ComponentProps<typeof Picture>, 'label' | 'children'> & {
	title: string;
	/** When it was, what it takes. */
	note?: ReactNode;
	/** The button that opens its other actions. */
	menu?: ReactNode;
	choice?: Choice | null | undefined;
}) {
	const t = useT();
	const { opens, channel } = picture;
	const label = title || (opens === 'channel' ? channel.name : t.stream.untitled);
	return (
		<article className="tile" data-chosen={choice?.chosen ? '' : undefined}>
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
			<div inert={!!choice}>
				<Picture {...picture} label={label} />
			</div>
			<div className="tile-words" inert={!!choice}>
				<div className="tile-text">
					<h3 className="tile-title">
						{/* The words open the same page, for the mouse only: the picture is the link one tabs to. */}
						{opens === 'nothing' ? null : (
							<PictureLink
								opens={opens}
								login={channel.login}
								className="tile-link"
								aria-hidden
								tabIndex={-1}
							/>
						)}
						<Title>{label}</Title>
					</h3>
					{note ? <p className="tile-note">{note}</p> : null}
				</div>
				{menu ? <div className="tile-menu">{menu}</div> : null}
			</div>
		</article>
	);
}
