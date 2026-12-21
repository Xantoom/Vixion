export type SetupIssue = 'code' | 'username' | 'weak_password' | 'long_password' | 'mismatch';

// Match the server's code comparison, character count and UTF-8 byte limit.
export function setupIssue(code: string, username: string, password: string, confirm: string): SetupIssue | null {
	if (code.replace(/[^a-z0-9]/gi, '').length !== 8) return 'code';
	if (!validUsername(username)) return 'username';
	const issue = passwordIssue(password);
	if (issue) return issue;
	return password === confirm ? null : 'mismatch';
}

export function validUsername(username: string) {
	return /^[\p{Alphabetic}\p{Number}_.-]{2,32}$/u.test(username.trim());
}

export function passwordIssue(password: string) {
	if (!/^.{8}/su.test(password)) return 'weak_password';
	if (new TextEncoder().encode(password).length > 256) return 'long_password';
	return null;
}
