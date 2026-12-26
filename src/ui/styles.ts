import { Notice, TFile, TFolder, type Setting, type SettingDefinitionRender } from 'obsidian';
import { t } from '../i18n';
import type GlasspanePlugin from '../main';
import { MAX_PAGE_RULES, type PageGlass, type PageRule, type PageRuleKind } from '../settings/model';
import { exportStyle, importStyle } from '../settings/transfer';
import type { SettingsContext } from './context';
import { ConfirmModal, ImportModal, NameModal } from './modals';
import { uniqueName } from './named-looks';
import { ruleKindOf, wallpaperOf } from './page-kind';
import { StylePicker, VaultPicker } from './pickers';
import { buttonRow, iconButton } from './rows';
import { copyText, downloadText, fileName } from './share';

/** Styles are glass of the user's own under a name, kept among the rules for pages. */

function namesOf(styles: readonly PageRule[]): string[] {
	return styles.map(({ path }) => path);
}

function isFull(plugin: GlasspanePlugin): boolean {
	if (plugin.data.pages.length < MAX_PAGE_RULES) return false;
	new Notice(t('pages.add.full', { max: MAX_PAGE_RULES }));
	return true;
}

/** Asks for a name and keeps the glass under it. */
export function saveAsStyle(plugin: GlasspanePlugin, glass: PageGlass, onSaved?: () => void): void {
	if (isFull(plugin)) return;
	const taken = namesOf(plugin.styles);
	new NameModal(plugin.app, {
		title: t('styles.save'),
		action: t('looks.save.button'),
		initial: uniqueName(t('styles.name.default'), taken),
		taken,
		takenMessage: t('styles.name.taken'),
		onSubmit: (name) => {
			plugin.setPageGlass('style', name, glass);
			onSaved?.();
		},
	}).open();
}

/** Lets the user pick a style for a note or a folder. */
export function pickStyleFor(plugin: GlasspanePlugin, kind: PageRuleKind, path: string): void {
	new StylePicker(plugin.app, plugin.styles, (style) => giveStyle(plugin, style, kind, path)).open();
}

function giveStyle(plugin: GlasspanePlugin, style: PageRule, kind: PageRuleKind, path: string): void {
	if (!plugin.setPageGlass(kind, path, style.glass)) return;
	new Notice(t('styles.used', { page: path.split('/').pop()?.replace(/\.md$/, '') ?? path, name: style.path }));
}

/** Tells how a note names a style in its properties. */
export function howRow(): SettingDefinitionRender {
	return { name: t('styles.how'), desc: t('styles.how.desc'), render: () => undefined };
}

export function importStyleRow({ app, plugin }: SettingsContext): SettingDefinitionRender {
	return buttonRow({
		name: t('styles.import.name'),
		desc: t('styles.import.desc'),
		button: t('looks.import.button'),
		onClick: () => {
			if (isFull(plugin)) return;
			new ImportModal<PageGlass>(app, {
				title: t('styles.import.name'),
				action: t('styles.import.action'),
				waiting: t('styles.import.waiting'),
				foundName: (name) => t('styles.import.foundName', { name }),
				found: t('styles.import.found'),
				fallbackName: t('styles.name.default'),
				errors: {
					'too-large': t('styles.import.error.too-large'),
					'wrong-kind': t('styles.import.error.wrong-kind'),
					'newer-version': t('styles.import.error.newer-version'),
				},
				read: (text) => {
					const result = importStyle(text);
					return result.ok ? { ok: true, name: result.name, content: result.glass } : result;
				},
				onImport: (name, glass) => plugin.setPageGlass('style', uniqueName(name, namesOf(plugin.styles)), glass),
			}).open();
		},
	});
}

export function styleRow(context: SettingsContext, style: PageRule): SettingDefinitionRender {
	const { app, plugin } = context;
	const { id, path: name, glass } = style;
	const exported = (): string => exportStyle(name, plugin.pageRule('style', name)?.glass ?? glass);
	return {
		id,
		name,
		desc: wallpaperOf(glass),
		render: (setting: Setting) => {
			setting.addButton((button) => {
				button.setButtonText(t('pages.edit')).onClick(() => plugin.editPageGlass('style', name));
			});
			iconButton(setting, 'file-input', t('styles.use'), () => {
				const targets = app.vault.getAllLoadedFiles().filter((file): file is TFile | TFolder => ruleKindOf(file) !== null);
				new VaultPicker(app, targets, t('styles.pick.target'), (file) => {
					const kind = ruleKindOf(file);
					// As it is by now: this row is not built again for every change of the style.
					const current = plugin.styles.find((other) => other.id === id);
					if (kind && current) giveStyle(plugin, current, kind, file.path);
				}).open();
			});
			iconButton(setting, 'pencil', t('looks.rename'), () => {
				new NameModal(app, {
					title: t('looks.rename'),
					action: t('looks.rename'),
					initial: name,
					taken: namesOf(plugin.styles.filter((other) => other.id !== id)),
					takenMessage: t('styles.name.taken'),
					onSubmit: (next) => {
						if (next === name) return;
						plugin.renameStyle(id, next);
						new Notice(t('styles.renamed'));
					},
				}).open();
			});
			iconButton(setting, 'copy', t('looks.export.copy'), () => void copyText(setting.settingEl, exported(), { copied: t('styles.export.copied'), failed: t('styles.export.failed') }));
			iconButton(setting, 'download', t('looks.export.file'), () => downloadText(setting.settingEl, fileName(name), exported()));
			iconButton(setting, 'trash-2', t('looks.delete'), () => {
				new ConfirmModal(app, {
					title: t('styles.delete.title'),
					message: t('styles.delete.message', { name }),
					action: t('looks.delete'),
					onConfirm: () => plugin.removePageRule(id),
				}).open();
			});
		},
	};
}
