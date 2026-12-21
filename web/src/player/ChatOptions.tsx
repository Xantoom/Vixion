import { SlidersHorizontal } from 'lucide-react';
import { IconButton, Popover, Select, Switch } from 'xantoom-design/react';
import { useT } from '@/i18n';
import { usePrefs } from '@/stores/prefs';
import { WordList } from '@/ui/WordList';

/** How the chat reads on this device: its size, its width beside the video, and what it leaves out. */
export function ChatOptions() {
	const t = useT().chat;
	const { chatWidth, chatSize, hideBots, hideCommands, hidePeople, set } = usePrefs();
	return (
		<Popover
			label={t.options}
			className="w-72 p-4"
			trigger={(props) => (
				<IconButton {...props} label={t.options}>
					<SlidersHorizontal />
				</IconButton>
			)}
		>
			<div className="x-stack" data-gap="4">
				<Select
					label={t.size}
					value={chatSize}
					onChange={(value) => {
						set({ chatSize: value });
					}}
					options={(['small', 'normal', 'large'] as const).map((value) => ({ value, label: t.sizes[value] }))}
				/>
				<div className="hidden min-[75rem]:block">
					<Select
						label={t.width}
						value={chatWidth}
						onChange={(value) => {
							set({ chatWidth: value });
						}}
						options={(['auto', 'compact', 'wide'] as const).map((value) => ({
							value,
							label: t.widths[value],
						}))}
					/>
				</div>
				<Switch
					label={t.hideBots}
					checked={hideBots}
					onChange={(value) => {
						set({ hideBots: value });
					}}
				/>
				<Switch
					label={t.hideCommands}
					checked={hideCommands}
					onChange={(value) => {
						set({ hideCommands: value });
					}}
				/>
				<WordList
					label={t.hidePeople}
					placeholder={t.username}
					words={hidePeople}
					onChange={(value) => {
						set({ hidePeople: value });
					}}
				/>
			</div>
		</Popover>
	);
}
