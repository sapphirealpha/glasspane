import { EditableFileView, MarkdownView, TFile, TFolder, type Menu, type TAbstractFile, type WorkspaceLeaf } from 'obsidian';
import { t } from '../i18n';
import type GlasspanePlugin from '../main';
import type { PageRuleKind } from '../settings/model';
import { ICON } from './icon';

/** The kind of rule a file can have, or null when page glass does not apply to it. */
export function ruleKindOf(file: TAbstractFile): PageRuleKind | null {
	// Notes opened from outside the vault are not in its index, and no rule could find them again.
	if (file.vault.getAbstractFileByPath(file.path) !== file) return null;
	if (file instanceof TFolder) return file.isRoot() ? null : 'folder';
	return file instanceof TFile && file.extension === 'md' ? 'note' : null;
}

/**
 * Whether the file has a view of its own in this tab, which no glass lies in. Drawings and boards are
 * notes too. The local graph also belongs to a note, but there the menu is that of one of its dots.
 */
function hasOtherView({ view }: WorkspaceLeaf, file: TAbstractFile): boolean {
	return view instanceof EditableFileView && view.file === file && !(view instanceof MarkdownView);
}

/** Adds the page glass entries to the menu of a note or folder. `leaf` is the tab that the menu belongs to, if it belongs to one. */
export function addPageGlassItems(plugin: GlasspanePlugin, menu: Menu, file: TAbstractFile, leaf?: WorkspaceLeaf): void {
	const kind = ruleKindOf(file);
	if (!kind || (leaf && hasOtherView(leaf, file))) return;
	const own = plugin.pageRule(kind, file.path);
	menu.addItem((item) => {
		item
			.setTitle(t(own ? 'pages.menu.adjust' : 'pages.menu.add'))
			.setIcon(ICON)
			.setSection('view')
			.onClick(() => plugin.editPageGlass(kind, file.path));
	});
	if (!own) return;
	menu.addItem((item) => {
		item
			.setTitle(t('pages.menu.remove'))
			.setIcon('square-x')
			.setSection('view')
			.onClick(() => plugin.removePageRule(own.id));
	});
}
