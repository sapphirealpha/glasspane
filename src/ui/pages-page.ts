import { TFile, TFolder, type Setting, type SettingDefinitionPage, type SettingDefinitionRender, type TAbstractFile } from 'obsidian';
import { t } from '../i18n';
import { allTags } from '../pages/page-facts';
import { MAX_PAGE_RULES, type PageRule } from '../settings/model';
import type { SettingsContext } from './context';
import { ruleKindOf, wallpaperOf } from './page-kind';
import { TagPicker, VaultPicker } from './pickers';
import { iconButton } from './rows';
import { howRow, importStyleRow, styleRow } from './styles';

export function pagesPage(context: SettingsContext): SettingDefinitionPage {
	const { styles } = context.plugin;
	const pages = context.plugin.data.pages.filter(({ kind }) => kind !== 'style');
	return {
		type: 'page',
		name: t('pages.title'),
		desc: t('pages.desc'),
		displayValue: () => (pages.length > 0 ? t('pages.count', { count: pages.length }) : ''),
		items: [
			forAllRow(context),
			addRow(context),
			{ type: 'list', heading: t('pages.list'), emptyState: t('pages.list.empty'), items: pages.filter(({ kind }) => kind !== 'vault').map((rule) => ruleRow(context, rule)) },
			{ type: 'group', heading: t('styles.title'), items: [howRow(), importStyleRow(context)] },
			{ type: 'list', heading: t('styles.saved'), emptyState: t('styles.saved.empty'), items: styles.map((style) => styleRow(context, style)) },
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
			iconButton(setting, 'trash-2', t('pages.remove'), () => plugin.removePageRule(own.id));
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
			setting.addButton((button) => {
				button
					.setButtonText(t('pages.add.tag'))
					.setDisabled(full)
					.onClick(() => new TagPicker(app, allTags(app), (tag) => plugin.editPageGlass('tag', tag)).open());
			});
		},
	};
}

const ROW_TEXTS = { note: 'pages.row.note', folder: 'pages.row.folder', tag: 'pages.row.tag' } as const;

function ruleRow({ app, plugin }: SettingsContext, { id, kind, path, glass }: PageRule): SettingDefinitionRender {
	const place = kind === 'folder' || kind === 'tag' ? kind : 'note';
	return {
		id,
		name: { folder: `${path}/`, tag: `#${path}`, note: path.replace(/\.md$/, '') }[place],
		render: (setting: Setting) => {
			// Looked up here, because the rows are put together before the vault has loaded.
			const file = app.vault.getAbstractFileByPath(path);
			const found = place === 'tag' || (place === 'folder' ? file instanceof TFolder : file instanceof TFile);
			setting.setDesc(found ? t(ROW_TEXTS[place], { wallpaper: wallpaperOf(glass) }) : t('pages.row.missing'));
			setting.addButton((button) => {
				button.setButtonText(t('pages.edit')).onClick(() => plugin.editPageGlass(kind, path));
			});
			iconButton(setting, 'trash-2', t('pages.remove'), () => plugin.removePageRule(id));
		},
	};
}
