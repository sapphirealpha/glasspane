import { TFile, TFolder, type Setting, type SettingDefinitionPage, type SettingDefinitionRender, type TAbstractFile } from 'obsidian';
import { t } from '../i18n';
import { MAX_PAGE_RULES, type PageRule } from '../settings/model';
import type { SettingsContext } from './context';
import { ruleKindOf } from './page-menu';
import { VaultPicker } from './page-modal';

export function pagesPage(context: SettingsContext): SettingDefinitionPage {
	const { pages } = context.plugin.data;
	return {
		type: 'page',
		name: t('pages.title'),
		desc: t('pages.desc'),
		displayValue: () => (pages.length > 0 ? t('pages.count', { count: pages.length }) : ''),
		items: [
			forAllRow(context),
			addRow(context),
			{ type: 'list', heading: t('pages.list'), emptyState: t('pages.list.empty'), items: pages.filter(({ kind }) => kind !== 'vault').map((rule) => ruleRow(context, rule)) },
		],
	};
}

/** The glass of every note that no other rule is about. */
function forAllRow({ plugin }: SettingsContext): SettingDefinitionRender {
	const own = plugin.pageRule('vault', '');
	return {
		name: t('pages.all'),
		desc: t('pages.all.desc'),
		render: (setting) => {
			setting.addButton((button) => {
				button.setButtonText(t(own ? 'pages.edit' : 'pages.all.add')).onClick(() => plugin.editPageGlass('vault', ''));
			});
			if (!own) return;
			setting.addExtraButton((button) => {
				button
					.setIcon('trash-2')
					.setTooltip(t('pages.remove'))
					.onClick(() => plugin.removePageRule(own.id));
			});
		},
	};
}

function addRow(context: SettingsContext): SettingDefinitionRender {
	const { app, plugin } = context;
	const full = plugin.data.pages.length >= MAX_PAGE_RULES;
	const edit = (file: TAbstractFile): void => {
		const kind = ruleKindOf(file);
		if (kind) plugin.editPageGlass(kind, file.path);
	};
	return {
		name: t('pages.add'),
		desc: full ? t('pages.add.full', { max: MAX_PAGE_RULES }) : t('pages.add.desc'),
		render: (setting) => {
			setting.addButton((button) => {
				button
					.setButtonText(t('pages.add.note'))
					.setDisabled(full)
					.onClick(() => new VaultPicker<TFile>(app, app.vault.getFiles().filter((file) => ruleKindOf(file) === 'note'), t('pages.pick.note'), edit).open());
			});
			setting.addButton((button) => {
				button
					.setButtonText(t('pages.add.folder'))
					.setDisabled(full)
					.onClick(() => new VaultPicker<TFolder>(app, app.vault.getAllFolders(false), t('pages.pick.folder'), edit).open());
			});
		},
	};
}

function ruleRow({ app, plugin }: SettingsContext, { id, kind, path, glass }: PageRule): SettingDefinitionRender {
	return {
		id,
		name: kind === 'folder' ? `${path}/` : path.replace(/\.md$/, ''),
		render: (setting: Setting) => {
			// Looked up here, because the rows are put together before the vault has loaded.
			const file = app.vault.getAbstractFileByPath(path);
			const found = kind === 'folder' ? file instanceof TFolder : file instanceof TFile;
			const wallpaper = glass.source === 'image' && glass.image ? glass.image : t(`pages.scene.${glass.scene}`);
			setting.setDesc(found ? t(kind === 'folder' ? 'pages.row.folder' : 'pages.row.note', { wallpaper }) : t('pages.row.missing'));
			setting.addButton((button) => {
				button.setButtonText(t('pages.edit')).onClick(() => plugin.editPageGlass(kind, path));
			});
			setting.addExtraButton((button) => {
				button
					.setIcon('trash-2')
					.setTooltip(t('pages.remove'))
					.onClick(() => plugin.removePageRule(id));
			});
		},
	};
}
