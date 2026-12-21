import { X } from 'lucide-react';
import { useId, useState } from 'react';
import { TextField } from 'xantoom-design/react';
import { useT } from '@/i18n';

/** A short list of words typed one by one: Enter adds, each can be removed. Leaving the field adds what is typed. */
export function WordList({
	label,
	placeholder,
	words,
	suggestions = [],
	onChange,
}: {
	label: string;
	placeholder: string;
	words: string[];
	suggestions?: string[];
	onChange: (words: string[]) => void;
}) {
	const t = useT();
	const list = useId();
	const [text, setText] = useState('');
	const add = () => {
		const word = text.trim();
		setText('');
		if (word && !words.some((other) => other.toLowerCase() === word.toLowerCase())) onChange([...words, word]);
	};
	return (
		<div className="x-stack" data-gap="2">
			<TextField
				label={label}
				placeholder={placeholder}
				value={text}
				maxLength={100}
				enterKeyHint="done"
				list={suggestions.length ? list : undefined}
				onChange={(event) => {
					setText(event.target.value);
				}}
				onBlur={add}
				onKeyDown={(event) => {
					// Enter with nothing typed still saves the form.
					if (event.key !== 'Enter' || !text.trim() || event.nativeEvent.isComposing) return;
					event.preventDefault();
					add();
				}}
			/>
			{suggestions.length ? (
				<datalist id={list}>
					{suggestions.map((word) => (
						<option key={word} value={word} />
					))}
				</datalist>
			) : null}
			{words.length ? (
				<ul className="flex flex-wrap gap-2">
					{words.map((word) => (
						<li key={word} className="x-chip max-w-full">
							<span className="truncate">{word}</span>
							<button
								type="button"
								aria-label={t.common.removeItem(word)}
								onClick={() => {
									onChange(words.filter((other) => other !== word));
								}}
							>
								<X size={14} aria-hidden />
							</button>
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}
