/**
 * How the home page lays out what there is to show, whatever the number of recordings in progress, to finish and
 * finished, so that no line is left half empty.
 */

export type Kind = 'now' | 'resume' | 'latest';

export interface Block {
	of: Kind;
	/** How many it shows, from the first one not shown yet. */
	count: number;
	/**
	 * `tiles`: side by side, one column each, over several lines past four. `side`: beside one large picture, in its
	 * height. `strip`: small pictures with their words at the side.
	 */
	form: 'tiles' | 'side' | 'strip';
}

/**
 * How many tiles each line of a block holds: three or four once they need several lines, all of them full, the
 * larger pictures first.
 */
export function rows(count: number): number[] {
	if (count <= 4) return count > 0 ? [count] : [];
	if (count === 5) return [2, 3];
	const lines = Math.ceil(count / 4);
	const threes = lines * 4 - count;
	return Array.from({ length: lines }, (_, line) => (line < threes ? 3 : 4));
}

/** What stands beside one large picture: another one, two or three lines, or a square of four. */
const beside = (of: Kind, available: number): Block => ({
	of,
	count: Math.min(available, 4),
	form: available === 1 ? 'tiles' : 'side',
});

/** The lines of the page, from top to bottom, each with one or two blocks. */
export function homeLines(now: number, resume: number, latest: number): Block[][] {
	const lines: Block[][] = [];
	const tiles = (of: Kind, count: number): Block => ({ of, count, form: 'tiles' });
	let left = latest;

	if (now + resume === 1) {
		const lead = tiles(now ? 'now' : 'resume', 1);
		if (left > 0) {
			const other = beside('latest', left);
			left -= other.count;
			lines.push([lead, other]);
		} else lines.push([{ ...lead, form: 'strip' }]);
	} else if (now === 1) {
		lines.push([tiles('now', 1), beside('resume', resume)]);
	} else if (now + resume > 0 && now + resume <= 3) {
		lines.push([...(now ? [tiles('now', now)] : []), ...(resume ? [tiles('resume', resume)] : [])]);
	} else {
		if (now) lines.push([tiles('now', now)]);
		if (resume) {
			const shown = Math.min(resume, 4);
			const filler = Math.min(left, 4 - shown);
			left -= filler;
			lines.push([tiles('resume', shown), ...(filler ? [tiles('latest', filler)] : [])]);
		}
	}

	if (left >= 4) lines.push([tiles('latest', left >= 8 ? 8 : 4)]);
	// A few more under those already shown would only be a line half empty: the library has them.
	else if (left > 0 && left === latest) lines.push([{ of: 'latest', count: left, form: 'strip' }]);
	return lines;
}
