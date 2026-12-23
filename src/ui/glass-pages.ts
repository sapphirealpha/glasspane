import { normalizePath, type SettingDefinition, type SettingDefinitionPage, type SettingFileControl } from 'obsidian';
import { t } from '../i18n';
import {
	BUILTIN_WALLPAPERS,
	GLASS_MODES,
	LIMITS,
	MAC_MATERIALS,
	WALLPAPER_FITS,
	WALLPAPER_KINDS,
	WINDOWS_MATERIALS,
	type WallpaperKind,
} from '../settings/model';
import type { SettingsContext } from './context';
import { isImage } from './images';
import { choice, note, percent, pixels, slider } from './rows';
import { imageMissingRow, lightEffectsRow, nativeIssueRow } from './status-rows';

export function glassPage(context: SettingsContext): SettingDefinitionPage {
	const glass = (): boolean => context.mode !== 'off';
	return {
		type: 'page',
		name: t('glass.title'),
		desc: t('glass.desc'),
		displayValue: () => t(`glass.mode.${context.look.glass.mode}`),
		status: () => (context.nativeIssue === null ? null : 'warning'),
		items: [
			{
				name: t('glass.mode'),
				desc: t('glass.mode.desc'),
				control: choice('look.glass.mode', GLASS_MODES, (mode) => t(`glass.mode.${mode}`)),
			},
			nativeIssueRow(context),
			...materialRows(context),
			lightEffectsRow(context, glass),
			{
				name: t('glass.saturation'),
				desc: t('glass.saturation.desc'),
				visible: () => context.mode === 'wallpaper',
				control: slider('look.glass.saturation', LIMITS.saturation, percent),
			},
			{
				name: t('glass.highlight'),
				desc: t('glass.highlight.desc'),
				visible: glass,
				control: slider('look.glass.highlight', LIMITS.highlight, percent),
			},
			{
				name: t('glass.shadow'),
				desc: t('glass.shadow.desc'),
				visible: glass,
				control: slider('look.glass.shadow', LIMITS.shadow, percent),
			},
			{
				name: t('glass.popouts'),
				desc: t('glass.popouts.desc'),
				visible: glass,
				control: { type: 'toggle', key: 'look.glass.popouts' },
			},
		],
	};
}

/** Only the materials of this system. The choice for the other one stays in the look. */
function materialRows(context: SettingsContext): SettingDefinition[] {
	const visible = (): boolean => context.look.glass.mode === 'native';
	if (process.platform === 'win32') {
		return [
			note(t('glass.note'), t('glass.note.windows'), visible),
			{
				name: t('glass.material'),
				desc: t('glass.material.windows'),
				visible,
				control: choice('look.glass.windowsMaterial', WINDOWS_MATERIALS, (material) => t(`glass.material.${material}`)),
			},
		];
	}
	if (process.platform === 'darwin') {
		return [
			note(t('glass.note'), t('glass.note.mac'), visible),
			{
				name: t('glass.material'),
				desc: t('glass.material.mac'),
				visible,
				control: choice('look.glass.macMaterial', MAC_MATERIALS, (material) => t(`glass.material.${material}`)),
			},
		];
	}
	return [];
}

export function wallpaperPage(context: SettingsContext): SettingDefinitionPage {
	const only = (kind: WallpaperKind) => (): boolean => context.look.wallpaper.kind === kind;
	return {
		type: 'page',
		name: t('wallpaper.title'),
		desc: t('wallpaper.desc'),
		visible: () => context.mode === 'wallpaper',
		displayValue: () => {
			const { kind, builtin } = context.look.wallpaper;
			return kind === 'builtin' ? t(`wallpaper.builtin.${builtin}`) : t(`wallpaper.kind.${kind}`);
		},
		status: () => (context.imageMissing ? 'warning' : null),
		items: [
			{
				name: t('wallpaper.kind'),
				desc: t('wallpaper.kind.desc'),
				control: choice('look.wallpaper.kind', WALLPAPER_KINDS, (kind) => t(`wallpaper.kind.${kind}`)),
			},
			{
				name: t('wallpaper.builtin'),
				visible: only('builtin'),
				control: choice('look.wallpaper.builtin', BUILTIN_WALLPAPERS, (name) => t(`wallpaper.builtin.${name}`)),
			},
			{
				name: t('wallpaper.from'),
				visible: only('gradient'),
				control: { type: 'color', key: 'look.wallpaper.gradient.from' },
			},
			{
				name: t('wallpaper.via'),
				visible: only('gradient'),
				control: { type: 'color', key: 'look.wallpaper.gradient.via' },
			},
			{
				name: t('wallpaper.to'),
				visible: only('gradient'),
				control: { type: 'color', key: 'look.wallpaper.gradient.to' },
			},
			{
				name: t('wallpaper.angle'),
				desc: t('wallpaper.angle.desc'),
				visible: only('gradient'),
				control: slider('look.wallpaper.gradient.angle', LIMITS.angle, (value) => `${value}°`),
			},
			imageMissingRow(context),
			{
				name: t('wallpaper.image'),
				desc: t('wallpaper.image.desc'),
				visible: only('image'),
				control: imageControl(context),
			},
			{
				name: t('wallpaper.fit'),
				desc: t('wallpaper.fit.desc'),
				visible: only('image'),
				control: choice('look.wallpaper.fit', WALLPAPER_FITS, (fit) => t(`wallpaper.fit.${fit}`)),
			},
			{
				name: t('wallpaper.dim'),
				desc: t('wallpaper.dim.desc'),
				control: slider('look.wallpaper.dim', LIMITS.dim, percent),
			},
			{
				name: t('wallpaper.blur'),
				desc: t('wallpaper.blur.desc'),
				control: slider('look.wallpaper.blur', LIMITS.wallpaperBlur, pixels),
			},
		],
	};
}

function imageControl({ app }: SettingsContext): SettingFileControl {
	return {
		type: 'file',
		key: 'look.wallpaper.image',
		filter: isImage,
		validate: (path) => {
			if (!path.trim()) return undefined;
			const file = app.vault.getFileByPath(normalizePath(path));
			return file && isImage(file) ? undefined : t('wallpaper.image.invalid');
		},
	};
}
