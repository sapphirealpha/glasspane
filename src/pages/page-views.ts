import { FileView, MarkdownView, type View } from 'obsidian';

/**
 * Views besides notes that can lie on glass. styles.css says for each what on it needs a ground, a shadow or another
 * colour. All but the last are the app's own. Other plugins have views too, but nobody knows what those show.
 */
const WITH_FILE = new Set(['bases', 'canvas', 'pdf', 'image', 'audio', 'video', 'excalidraw']);
const WITHOUT_FILE = new Set(['empty', 'graph', 'localgraph']);
/** Files that can have glass of their own, by the ending of their name. The others go with their folder and with all notes. */
const PAGES = new Set(['md', 'base', 'canvas']);

export function isPage(extension: string): boolean {
	return PAGES.has(extension);
}

/**
 * What a view shows, as far as that decides which glass it has: the path of its file, or '' where there is none, which
 * only the glass of all notes is for. Null for a view that has no glass.
 */
export function subjectOf(view: View): string | null {
	// One whose note is on its way has no file yet.
	if (view instanceof MarkdownView) return view.file?.path ?? '';
	// In a sidebar these are tools. They have the glass of the sidebar when that has any.
	if (view.containerEl.closest('.mod-sidedock')) return null;
	const type = view.getViewType();
	if (WITHOUT_FILE.has(type)) return '';
	return WITH_FILE.has(type) && view instanceof FileView ? (view.file?.path ?? '') : null;
}
