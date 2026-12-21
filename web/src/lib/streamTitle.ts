/** A piece of a title: plain text, or a mention of another channel. */
export type TitlePart = { at: number; text: string; login?: string };

/** Past this length, whole sections are dropped from the end instead of cutting mid-sentence. */
const ROOMY = 72;
/** A first section shorter than this says too little to stand alone. */
const TELLING = 12;

/**
 * A broadcast's title as it reads best in a list. Streamers fill titles with chat commands, hashtags, emoji and
 * sections split by bars: what is addressed to the chat goes, and a long title keeps its first sections. The
 * whole title stays on the channel's and the recording's own pages.
 */
export function shortTitle(raw: string): string {
	const clean = raw
		.replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u200d|\u20e3|\ufe0f|\p{Emoji_Modifier}/gu, ' ')
		.replace(/(^|[\s|,(])[!#]\p{L}[\p{L}\p{N}_-]*/gu, '$1')
		.replace(/\s*(?:->|=>)\s*/g, ' → ')
		.replace(/\(\s*\)|\[\s*\]/g, ' ')
		.replace(/\s+/g, ' ')
		.replace(/ ([,.])/g, '$1');
	let title = '';
	// The pieces alternate between sections and what separates them.
	const pieces = clean.split(/(\s*(?:\||\/\/|•)\s*|\s+[-–—]\s+)/u);
	for (let at = 0; at < pieces.length; at += 2) {
		const section = (pieces[at] ?? '').replace(/^[\s,;:/→–—-]+|[\s,;:/→–—-]+$/gu, '');
		if (!section) continue;
		const longer = title ? `${title} ${pieces[at - 1]?.trim()} ${section}` : section;
		if (longer.length > ROOMY && title.length >= TELLING) break;
		title = longer;
	}
	return title || raw.trim();
}

/** Splits a title around its mentions: `@name` opens that channel. */
export function titleParts(title: string): TitlePart[] {
	const parts: TitlePart[] = [];
	let from = 0;
	for (const match of title.matchAll(/(?<![\w@.])@(\w{3,25})(?!\w)/g)) {
		if (match.index > from) parts.push({ at: from, text: title.slice(from, match.index) });
		parts.push({ at: match.index, text: match[0], login: (match[1] ?? '').toLowerCase() });
		from = match.index + match[0].length;
	}
	if (from < title.length) parts.push({ at: from, text: title.slice(from) });
	return parts;
}
