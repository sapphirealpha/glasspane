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
