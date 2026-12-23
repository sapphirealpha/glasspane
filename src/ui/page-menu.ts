import { TFile, TFolder, type Menu, type TAbstractFile } from 'obsidian';
import { t } from '../i18n';
import type GlasspanePlugin from '../main';
import type { PageRuleKind } from '../settings/model';

/** The kind of rule a file can have, or null when page glass does not apply to it. */
export function ruleKindOf(file: TAbstractFile): PageRuleKind | null {
	// Notes opened from outside the vault are not in its index, and no rule could find them again.
	if (file.vault.getAbstractFileByPath(file.path) !== file) return null;
	if (file instanceof TFolder) return file.isRoot() ? null : 'folder';
	return file instanceof TFile && file.extension === 'md' ? 'note' : null;
}

/** Adds the page glass entries to the menu of a note or folder. */
export function addPageGlassItems(plugin: GlasspanePlugin, menu: Menu, file: TAbstractFile): void {
	const kind = ruleKindOf(file);
	if (!kind) return;
	const own = plugin.pageRule(kind, file.path);
	menu.addItem((item) => {
		item
			.setTitle(t(own ? 'pages.menu.adjust' : 'pages.menu.add'))
			.setIcon('app-window')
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
