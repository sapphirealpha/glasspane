import type { SettingDefinitionRender } from 'obsidian';
import { t } from '../i18n';
import type { SettingsContext } from './context';
import { buttonRow, liveNote } from './rows';

/** Messages above the pages. Each one appears only while it applies. */
export function statusRows(context: SettingsContext): SettingDefinitionRender[] {
	const { plugin } = context;
	const active = (): boolean => plugin.data.enabled && !plugin.isPaused;
	return [
		buttonRow({
			name: t('paused.name'),
			desc: t('paused.desc'),
			visible: () => plugin.isPaused,
			button: t('safe.retry'),
			onClick: () => plugin.resume(),
		}),
		liveNote(context, {
			name: t('conflicts.name'),
			visible: () => context.conflicts.length > 0,
			text: () => t('conflicts.desc', { names: context.conflicts.join(', ') }),
			extend: (setting) => {
				setting.addButton((button) => {
					button.setButtonText(t('conflicts.check')).onClick(() => context.checkConflicts());
				});
			},
		}),
		nativeIssueRow(context),
		imageMissingRow(context),
		liveNote(context, {
			name: t('transparency.name'),
			visible: () => active() && (plugin.data.look.glass.mode !== 'off' || plugin.data.pages.length > 0) && context.status.reducedTransparency,
			text: () => t('transparency.desc'),
		}),
		liveNote(context, {
			name: t('battery.name'),
			visible: () =>
				active() && context.status.onBattery && plugin.device.performance === 'full' && (context.status.compiled?.mode ?? 'off') !== 'off',
			text: () => t('battery.desc'),
		}),
	];
}

export function nativeIssueRow(context: SettingsContext): SettingDefinitionRender {
	return liveNote(context, {
		name: t('native.name'),
		// The text says that the wallpaper is shown instead, so it has to be.
		visible: () => context.nativeIssue !== null && context.status.compiled?.mode === 'wallpaper',
		text: () => {
			const issue = context.nativeIssue;
			return issue ? t(`native.${issue}`) : '';
		},
		extend: (setting) => {
			setting.addButton((button) => {
				button.setButtonText(t('native.switch')).onClick(() => {
					context.write('look.glass.mode', 'wallpaper');
					context.rebuild();
				});
			});
		},
	});
}

/** The sliders keep their meaning for other devices, so they stay, with a word about why nothing moves here. */
export function lightEffectsRow(context: SettingsContext, visible: () => boolean): SettingDefinitionRender {
	return liveNote(context, {
		name: t('light.name'),
		visible: () => context.status.lightEffects && visible(),
		text: () => t('light.desc'),
	});
}

export function imageMissingRow(context: SettingsContext): SettingDefinitionRender {
	return liveNote(context, {
		name: t('imageMissing.name'),
		visible: () => context.imageMissing && context.status.compiled?.mode === 'wallpaper',
		text: () => t('imageMissing.desc', { path: context.look.wallpaper.image }),
	});
}
