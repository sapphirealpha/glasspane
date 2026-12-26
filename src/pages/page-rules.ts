import type { GlasspaneData, PageGlass, PagePicture, PageRule, PageRuleKind } from '../settings/model';
import { followLooks, moved } from '../settings/moves';
import { NO_FACTS, NO_GLASS, type PageFacts } from './page-facts';

/**
 * Which notes get glass. A note's own rule wins, then what the note says about itself: the style that its property names,
 * and the rule of its tag. After that come the rule of the folder closest to it, and at last the one for every note.
 */
export function ruleFor(rules: readonly PageRule[], path: string, { tags, style }: PageFacts = NO_FACTS): PageRule | null {
	const own = rules.find((rule) => rule.kind === 'note' && rule.path === path);
	if (own) return own;
	if (style !== null) {
		const named = styleNamed(rules, style);
		if (named) return named;
		if (isSameName(style, NO_GLASS)) return null;
		// A name that no style has says nothing. It can be that of one which was deleted, or a slip of the pen.
	}
	return (
		closest(rules, 'tag', (tag) => tags.some((other) => isUnder(other.toLowerCase(), tag.toLowerCase()))) ??
		closest(rules, 'folder', (folder) => path.startsWith(`${folder}/`)) ??
		ruleForAll(rules)
	);
}

/** Of the rules that a note falls under the one that says most about it, and the first of those that say as much. */
function closest(rules: readonly PageRule[], kind: PageRuleKind, holds: (path: string) => boolean): PageRule | null {
	let best: PageRule | null = null;
	for (const rule of rules) {
		if (rule.kind === kind && holds(rule.path) && (!best || rule.path.length > best.path.length)) best = rule;
	}
	return best;
}

function isUnder(path: string, place: string): boolean {
	return path === place || path.startsWith(`${place}/`);
}

function isSameName(one: string, other: string): boolean {
	return one.toLowerCase() === other.toLowerCase();
}

/** The styles of the user's own, in the order in which they were saved. */
export function stylesAmong(rules: readonly PageRule[]): PageRule[] {
	return rules.filter(({ kind }) => kind === 'style');
}

/** Whoever writes a name into a note by hand does not look at capital letters. One that is right in those comes first. */
export function styleNamed(rules: readonly PageRule[], name: string): PageRule | null {
	const styles = stylesAmong(rules);
	return styles.find(({ path }) => path === name) ?? styles.find(({ path }) => isSameName(path, name)) ?? null;
}

/** The rule for every note that no other is about. */
export function ruleForAll(rules: readonly PageRule[]): PageRule | null {
	return rules.find(({ kind }) => kind === 'vault') ?? null;
}

export function isSameGlass(one: PageGlass | null | undefined, other: PageGlass | null | undefined): boolean {
	return JSON.stringify(one) === JSON.stringify(other);
}

/** What would give a page its glass if this rule were not there: its style, its tag, a folder around it, or the rule for all notes. */
export function sharedRule(rules: readonly PageRule[], { id: own, kind, path }: PageRule, facts: PageFacts = NO_FACTS): PageRule | null {
	// Notes with a tag can lie anywhere, and a style is about no note.
	if (kind !== 'note' && kind !== 'folder') return null;
	const others = rules.filter(({ id }) => id !== own);
	return kind === 'folder' ? ruleFor(others, `${path}/`) : ruleFor(others, path, facts);
}

/** Whether the page would look the same without this rule. */
export function saysNothingNew(rules: readonly PageRule[], rule: PageRule, facts: PageFacts = NO_FACTS): boolean {
	return isSameGlass(sharedRule(rules, rule, facts)?.glass, rule.glass);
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

function followOne<T extends PagePicture>(picture: T, from: string, to: string): T {
	const image = moved(picture.image, from, to);
	return image === picture.image ? picture : { ...picture, image };
}

/** The same glass with its pictures where they are now. */
export function followPicture(glass: PageGlass, from: string, to: string): PageGlass {
	const next = followOne(glass, from, to);
	const dark = next.dark && followOne(next.dark, from, to);
	return dark === next.dark ? next : { ...next, dark };
}

/** Keeps rules and their wallpapers pointing at files that were renamed or moved. Returns the same array when nothing did. */
export function followRename(rules: readonly PageRule[], from: string, to: string): readonly PageRule[] {
	let changed = false;
	const next = rules.map((rule) => {
		// A tag and a style have names, which only look like paths.
		const path = rule.kind === 'note' || rule.kind === 'folder' ? moved(rule.path, from, to) : rule.path;
		const glass = followPicture(rule.glass, from, to);
		if (path === rule.path && glass === rule.glass) return rule;
		changed = true;
		return { ...rule, path, glass };
	});
	if (!changed) return rules;
	// Moving a note onto the path of an older rule leaves two for one place; the one that moved is about this note.
	return next.filter((rule, index) => {
		const twin = next.findIndex((other, at) => at !== index && other.kind === rule.kind && other.path === rule.path);
		return twin === -1 || rule !== rules[index];
	});
}

/** The same for all settings at once, the looks as well. */
export function followAll(data: GlasspaneData, from: string, to: string): GlasspaneData {
	const pages = followRename(data.pages, from, to);
	const next = followLooks(data, from, to);
	return pages === data.pages ? next : { ...next, pages: [...pages] };
}
