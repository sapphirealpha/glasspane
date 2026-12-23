import type { SettingDefinitionPage } from 'obsidian';
import { t } from '../i18n';
import { PERFORMANCE_LEVELS, READABILITY_LEVELS } from '../settings/model';
import type { SettingsContext } from './context';
import { previousLookRow } from './looks-page';
import { buttonRow, choice } from './rows';

export function safetyPage(context: SettingsContext): SettingDefinitionPage {
	return {
		type: 'page',
		name: t('safety.title'),
		desc: t('safety.desc'),
		items: [
			{
				name: t('safety.readability'),
				desc: t('safety.readability.desc'),
				control: choice('readability', READABILITY_LEVELS, (level) => t(`safety.readability.${level}`)),
			},
			{
				name: t('safety.confirmRisky'),
				desc: t('safety.confirmRisky.desc'),
				control: { type: 'toggle', key: 'confirmRisky' },
			},
			{
				name: t('safety.respectSystem'),
				desc: t('safety.respectSystem.desc'),
				control: { type: 'toggle', key: 'respectSystem' },
			},
			buttonRow({
				name: t('safety.reset'),
				desc: t('safety.reset.desc'),
				button: t('safe.reset'),
				onClick: () => context.plugin.resetLook(),
				destructive: true,
			}),
			previousLookRow(context),
			{
				type: 'group',
				heading: t('safety.device'),
				items: [
					{
						name: t('safety.performance'),
						desc: t('safety.performance.desc'),
						control: choice('device.performance', PERFORMANCE_LEVELS, (level) => t(`safety.performance.${level}`)),
					},
					{
						name: t('safety.saveBattery'),
						desc: t('safety.saveBattery.desc'),
						control: { type: 'toggle', key: 'device.saveBattery' },
					},
					{
						name: t('safety.allowNative'),
						desc: t('safety.allowNative.desc'),
						control: { type: 'toggle', key: 'device.allowNative' },
					},
				],
			},
		],
	};
}
