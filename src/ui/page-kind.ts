import { TFile, TFolder, type TAbstractFile } from 'obsidian';
import { t } from '../i18n';
import { isPage } from '../pages/page-views';
import type { PageGlass, PageRuleKind } from '../settings/model';

/** The kind of rule a file can have, or null when page glass does not apply to it. */
export function ruleKindOf(file: TAbstractFile): PageRuleKind | null {
	// One that is gone by now. A note that was opened from outside the vault can have glass too, and has it again the next time.
	if (file.vault.getAbstractFileByPath(file.path) !== file) return null;
	if (file instanceof TFolder) return file.isRoot() ? null : 'folder';
	return file instanceof TFile && isPage(file.extension) ? 'note' : null;
}

/** The name of the wallpaper that a glass has, for a list. */
export function wallpaperOf({ source, image, scene }: PageGlass): string {
	return source === 'image' && image ? image : t(`pages.scene.${scene}`);
}
