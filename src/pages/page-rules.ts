import type { PageGlass, PageRule } from '../settings/model';

/** Which notes get glass. A note's own rule wins, then the rule of the folder closest to it, and at last the one for every note. */
export function ruleFor(rules: readonly PageRule[], path: string): PageRule | null {
	let best: PageRule | null = null;
	for (const rule of rules) {
		if (rule.kind === 'note') {
			if (rule.path === path) return rule;
		} else if (rule.kind === 'folder' && path.startsWith(`${rule.path}/`) && (!best || rule.path.length > best.path.length)) {
			best = rule;
		}
	}
	return best ?? ruleForAll(rules);
}

/** The rule for every note that no other is about. */
export function ruleForAll(rules: readonly PageRule[]): PageRule | null {
	return rules.find(({ kind }) => kind === 'vault') ?? null;
}

export function isSameGlass(one: PageGlass | null | undefined, other: PageGlass | null | undefined): boolean {
	return JSON.stringify(one) === JSON.stringify(other);
}

/** What would give a page its glass if this rule were not there: a folder around it, or the rule for all notes. */
export function sharedRule(rules: readonly PageRule[], { id: own, kind, path }: PageRule): PageRule | null {
	if (kind === 'vault') return null;
	return ruleFor(
		rules.filter(({ id }) => id !== own),
		kind === 'folder' ? `${path}/` : path,
	);
}

/** Whether the page would look the same without this rule. */
export function saysNothingNew(rules: readonly PageRule[], rule: PageRule): boolean {
	return isSameGlass(sharedRule(rules, rule)?.glass, rule.glass);
}

/**
 * Which of the pages that ask for the window gets it: the one used last, and otherwise the one that has it
 * already, so that nothing changes while a note without glass is in use beside it. Nothing has to change either
 * between two pages that have the `same` glass.
 */
export function leaderOf<T>(asking: readonly T[], recent: T | null, last: T | null, same: (one: T, other: T) => boolean = (): boolean => false): T | null {
	const [next, now] = [recent, last].map((page) => asking.find((other) => other === page)) as [T | undefined, T | undefined];
	if (next !== undefined && now !== undefined && same(next, now)) return now;
	return next ?? now ?? asking[0] ?? null;
}

function moved(path: string, from: string, to: string): string {
	if (path === from) return to;
	return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;
}

/** Keeps rules and their wallpapers pointing at files that were renamed or moved. Returns the same array when nothing did. */
export function followRename(rules: readonly PageRule[], from: string, to: string): readonly PageRule[] {
	let changed = false;
	const next = rules.map((rule) => {
		const path = moved(rule.path, from, to);
		const image = moved(rule.glass.image, from, to);
		if (path === rule.path && image === rule.glass.image) return rule;
		changed = true;
		return { ...rule, path, glass: { ...rule.glass, image } };
	});
	if (!changed) return rules;
	// Moving a note onto the path of an older rule leaves two for one place; the one that moved is about this note.
	return next.filter((rule, index) => {
		const twin = next.findIndex((other, at) => at !== index && other.kind === rule.kind && other.path === rule.path);
		return twin === -1 || rule !== rules[index];
	});
}
