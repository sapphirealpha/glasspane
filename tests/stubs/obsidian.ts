/** Stands in for the app's module, which only exists inside the app. Holds just what the tested files call. */

export function normalizePath(path: string): string {
	return path.split(/[\\/]+/).filter(Boolean).join('/');
}

export function getLanguage(): string {
	return 'en';
}

export class FileView {
	file: { path: string } | null = null;
}

export class MarkdownView extends FileView {}

/** Remembers what it was asked to show. */
export class Notice {
	static shown: Notice[] = [];
	readonly containerEl = { addClass: (): void => undefined, isConnected: true, ownerDocument: null as unknown };
	constructor(readonly content: unknown) {
		Notice.shown.push(this);
	}
	hide(): void {
		this.containerEl.isConnected = false;
	}
}

/** Those that the test has put into the cache. */
export function getAllTags(cache: { tags?: string[] }): string[] | null {
	return cache.tags ?? null;
}

export function parseFrontMatterEntry(frontmatter: Record<string, unknown> | null, key: RegExp): unknown {
	const name = Object.keys(frontmatter ?? {}).find((other) => key.test(other));
	return name === undefined ? null : frontmatter?.[name];
}
