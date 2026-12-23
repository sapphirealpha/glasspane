import type { PageRule } from '../settings/model';

/** Which notes get glass. A note's own rule wins, then the rule of the folder closest to it. */
export function ruleFor(rules: readonly PageRule[], path: string): PageRule | null {
	let best: PageRule | null = null;
	for (const rule of rules) {
		if (rule.kind === 'note') {
			if (rule.path === path) return rule;
		} else if (path.startsWith(`${rule.path}/`) && (!best || rule.path.length > best.path.length)) {
			best = rule;
		}
	}
	return best;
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
