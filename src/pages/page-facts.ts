import { getAllTags, parseFrontMatterEntry, type App } from 'obsidian';
import { sanitizeName, sanitizeTag } from '../settings/sanitize';

/** What a note says about itself that can decide on its glass. */
export interface PageFacts {
	/** Without the #. */
	tags: readonly string[];
	/** The style that its property names, or `NO_GLASS`. */
	style: string | null;
}

/** The property of a note that names one of the user's styles. The app does not tell capital letters apart in a name like that. */
const STYLE_PROPERTY = /^glass$/i;
/** As its value: this note has no glass, whatever its tags, its folder or all notes have. */
export const NO_GLASS = 'none';

export const NO_FACTS: PageFacts = { tags: [], style: null };

export function readFacts(property: unknown, tags: readonly string[]): PageFacts {
	// Who writes `glass: false` means the same.
	const style = property === false ? NO_GLASS : typeof property === 'number' ? String(property) : sanitizeName(property);
	return { tags: tags.map(nameOf), style: style === '' ? null : style };
}

/** A tag without the #, and without a slash that nothing follows, which the app leaves there. */
function nameOf(tag: string): string {
	return tag.replace(/^#/, '').replace(/\/+$/, '');
}

export function factsOf({ vault, metadataCache }: App, path: string): PageFacts {
	const file = path === '' ? null : vault.getFileByPath(path);
	const cache = file && metadataCache.getFileCache(file);
	return cache ? readFacts(parseFrontMatterEntry(cache.frontmatter ?? null, STYLE_PROPERTY), getAllTags(cache) ?? []) : NO_FACTS;
}

/** Every tag of the vault, and the ones above it: with `a/b` there is also `a`. */
export function allTags({ vault, metadataCache }: App): string[] {
	const tags = new Map<string, string>();
	for (const file of vault.getMarkdownFiles()) {
		const cache = metadataCache.getFileCache(file);
		for (const tag of (cache && getAllTags(cache)) ?? []) {
			const parts = nameOf(tag).split('/');
			for (let end = parts.length; end > 0; end--) {
				const name = parts.slice(0, end).join('/');
				// The app does not tell capital letters apart in a tag.
				if (sanitizeTag(name) !== '' && !tags.has(name.toLowerCase())) tags.set(name.toLowerCase(), name);
			}
		}
	}
	return [...tags.values()].sort((one, other) => one.localeCompare(other));
}
