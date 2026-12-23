import { ButtonComponent, Notice, type Setting, type SettingDefinitionPage, type SettingDefinitionRender } from 'obsidian';
import { t } from '../i18n';
import { MAX_SAVED_LOOKS, type Look, type SavedLook } from '../settings/model';
import { BUILTIN_LOOKS } from '../settings/presets';
import { exportLook } from '../settings/transfer';
import type { SettingsContext } from './context';
import { ConfirmModal, ImportModal, NameModal } from './modals';
import { fingerprint, namedLooks, nameOf, uniqueName } from './named-looks';
import { buttonRow } from './rows';

/** Long enough for the download to have started. */
const REVOKE_DELAY_MS = 10_000;

export function looksPage(context: SettingsContext): SettingDefinitionPage {
	return {
		type: 'page',
		name: t('looks.title'),
		desc: t('looks.desc'),
		displayValue: () => nameOf(context.look, context.plugin.data.saved) ?? '',
		items: [
			{
				type: 'group',
				heading: t('looks.current'),
				items: [previousLookRow(context), saveRow(context), exportRow(context), importRow(context)],
			},
			{
				type: 'group',
				heading: t('looks.builtin'),
				items: BUILTIN_LOOKS.map(({ id, look }) => ({
					name: t(`look.${id}`),
					desc: t(`look.${id}.desc`),
					render: (setting: Setting) => addApplyButton(context, setting, look),
				})),
			},
			{ type: 'list', heading: t('looks.saved'), emptyState: t('looks.saved.empty'), items: savedRows(context) },
		],
	};
}

/** Offered next to everything that replaces the whole look, so that no such button has to ask first. */
export function previousLookRow(context: SettingsContext): SettingDefinitionRender {
	return buttonRow({
		name: t('looks.previous.name'),
		desc: t('looks.previous.desc'),
		visible: () => context.canGoBack,
		button: t('looks.previous.button'),
		onClick: () => context.goBack(),
	});
}

function saveRow(context: SettingsContext): SettingDefinitionRender {
	return buttonRow({
		name: t('looks.save.name'),
		desc: t('looks.save.desc', { max: MAX_SAVED_LOOKS }),
		button: t('looks.save.button'),
		onClick: () => {
			const { saved } = context.plugin.data;
			if (saved.length >= MAX_SAVED_LOOKS) {
				new Notice(t('looks.save.full', { max: MAX_SAVED_LOOKS }));
				return;
			}
			const taken = namedLooks(saved).map(({ name }) => name);
			new NameModal(context.app, {
				title: t('looks.save.name'),
				action: t('looks.save.button'),
				initial: uniqueName(t('looks.name.default'), taken),
				taken,
				onSubmit: (name) => context.changeSaved([...context.plugin.data.saved, createSaved(name, context.look)]),
			}).open();
		},
	});
}

function exportRow(context: SettingsContext): SettingDefinitionRender {
	const exported = (): { name: string; text: string } => {
		const name = nameOf(context.look, context.plugin.data.saved) ?? t('looks.name.default');
		return { name, text: exportLook(name, context.look) };
	};
	return {
		name: t('looks.export.name'),
		desc: t('looks.export.desc'),
		render: (setting) => {
			setting.addButton((button) => {
				button.setButtonText(t('looks.export.copy')).onClick(() => copyText(setting.settingEl, exported().text));
			});
			setting.addButton((button) => {
				button.setButtonText(t('looks.export.file')).onClick(() => {
					const { name, text } = exported();
					downloadText(setting.settingEl, fileName(name), text);
				});
			});
		},
	};
}

async function copyText(el: HTMLElement, text: string): Promise<void> {
	try {
		// The clipboard only accepts text from the focused window, and settings have a window of their own.
		await el.win.navigator.clipboard.writeText(text);
		new Notice(t('looks.export.copied'));
	} catch (error) {
		console.error('Glasspane: the look could not be copied', error);
		new Notice(t('looks.export.failed'));
	}
}

function downloadText(el: HTMLElement, name: string, text: string): void {
	const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
	const link = el.createEl('a', { href: url, attr: { download: name } });
	link.click();
	link.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

/** Replaces what Windows and macOS do not allow in file names. */
function fileName(name: string): string {
	return `${name.replace(/[\\/:*?"<>|]/g, '-')}.glasspane.json`;
}

function importRow(context: SettingsContext): SettingDefinitionRender {
	return buttonRow({
		name: t('looks.import.name'),
		desc: t('looks.import.desc'),
		button: t('looks.import.button'),
		onClick: () => {
			new ImportModal(context.app, {
				canKeep: context.plugin.data.saved.length < MAX_SAVED_LOOKS,
				onImport: (name, look, keep) => {
					context.replaceLook(look);
					if (!keep) return;
					const { saved } = context.plugin.data;
					const free = uniqueName(name, namedLooks(saved).map((other) => other.name));
					context.changeSaved([...saved, createSaved(free, look)]);
				},
			}).open();
		},
	});
}

function createSaved(name: string, look: Look): SavedLook {
	return { id: crypto.randomUUID(), name, look };
}

function savedRows(context: SettingsContext): SettingDefinitionRender[] {
	const names: string[] = [];
	return context.plugin.data.saved.map((entry) => {
		// Saving refuses duplicates, but an edited or synced file can still contain them.
		const name = uniqueName(entry.name, names);
		names.push(name);
		return { name, render: (setting: Setting) => fillSavedRow(context, setting, entry) };
	});
}

function fillSavedRow(context: SettingsContext, setting: Setting, entry: SavedLook): () => void {
	const { app, plugin } = context;
	const { id, name } = entry;
	const replace = (change: (saved: SavedLook) => SavedLook): void =>
		context.changeSaved(plugin.data.saved.map((saved) => (saved.id === id ? change(saved) : saved)));

	const cleanup = addApplyButton(context, setting, entry.look);
	setting.addExtraButton((button) => {
		button
			.setIcon('pencil')
			.setTooltip(t('looks.rename'))
			.onClick(() => {
				new NameModal(app, {
					title: t('looks.rename'),
					action: t('looks.rename'),
					initial: name,
					taken: namedLooks(plugin.data.saved.filter((saved) => saved.id !== id)).map((other) => other.name),
					onSubmit: (next) => replace((saved) => ({ ...saved, name: next })),
				}).open();
			});
	});
	setting.addExtraButton((button) => {
		button
			.setIcon('save')
			.setTooltip(t('looks.overwrite'))
			.onClick(() => {
				new ConfirmModal(app, {
					title: t('looks.overwrite.title'),
					message: t('looks.overwrite.message', { name }),
					action: t('looks.overwrite.button'),
					onConfirm: () => replace((saved) => ({ ...saved, look: context.look })),
				}).open();
			});
	});
	setting.addExtraButton((button) => {
		button
			.setIcon('trash-2')
			.setTooltip(t('looks.delete'))
			.onClick(() => {
				new ConfirmModal(app, {
					title: t('looks.delete.title'),
					message: t('looks.delete.message', { name }),
					action: t('looks.delete'),
					onConfirm: () => context.changeSaved(plugin.data.saved.filter((saved) => saved.id !== id)),
				}).open();
			});
	});
	return cleanup;
}

/** The button says so while this look is the one in use. Returns the cleanup for the row. */
function addApplyButton(context: SettingsContext, setting: Setting, look: Look): () => void {
	const wanted = fingerprint(look);
	const button = new ButtonComponent(setting.controlEl).onClick(() => context.replaceLook(look));
	return context.watch(setting.settingEl, () => {
		const inUse = fingerprint(context.look) === wanted;
		button.setButtonText(t(inUse ? 'looks.applied' : 'looks.apply')).setDisabled(inUse);
	});
}
