/**
 * How many tiles each line of a wall holds: three or four once they need several lines, all of them full, the
 * larger pictures first.
 */
export function rows(count: number): number[] {
	if (count <= 4) return count > 0 ? [count] : [];
	if (count === 5) return [2, 3];
	const lines = Math.ceil(count / 4);
	const threes = lines * 4 - count;
	return Array.from({ length: lines }, (_, line) => (line < threes ? 3 : 4));
}
