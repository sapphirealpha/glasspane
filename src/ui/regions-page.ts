import { Notice, type SettingDefinitionPage } from 'obsidian';
import { t } from '../i18n';
import { FLOATING_REGIONS, LIMITS, REGION_IDS, type Look, type RegionId } from '../settings/model';
import type { SettingsContext } from './context';
import { liveNote, note, optionalColorRow, percent, pixels, slider } from './rows';
import { lightEffectsRow } from './status-rows';
import { themeColor } from './theme-color';

/** Everything that opens on top of the workspace or in a window of its own. */
const PANELS: readonly RegionId[] = [...FLOATING_REGIONS, 'settings'];
const DOCKED = REGION_IDS.filter((id) => !PANELS.includes(id));

/** Regions that lie on the background colour. The others lie on the surface colour. */
const ON_BACKGROUND: readonly RegionId[] = ['editor', 'palette', 'dialogs', 'settings'];

export function regionsPage(context: SettingsContext): SettingDefinitionPage {
	return {
		type: 'page',
		name: t('regions.title'),
		desc: t('regions.desc'),
		items: [
			note(t('regions.inactive'), t('regions.inactive.desc'), () => context.mode === 'off'),
			{ type: 'group', heading: t('regions.workspace'), items: DOCKED.map((id) => regionPage(context, id)) },
			{ type: 'group', heading: t('regions.floating'), items: PANELS.map((id) => regionPage(context, id)) },
		],
	};
}

function regionPage(context: SettingsContext, id: RegionId): SettingDefinitionPage {
	const key = `look.regions.${id}`;
	const enabled = (): boolean => context.look.regions[id].enabled;
	const hasOwnBlur = (): boolean =>
		id !== 'tabs' && (context.mode !== 'native' || (FLOATING_REGIONS as readonly RegionId[]).includes(id));
	const raisedTo = (): number | undefined => context.status.compiled?.raised[id];
	const role = ON_BACKGROUND.includes(id) ? 'background' : 'surface';
	return {
		type: 'page',
		name: t(`region.${id}`),
		desc: t(`region.${id}.desc`),
		displayValue: () => {
			const { opacity, blur } = context.look.regions[id];
			if (!enabled()) return t('regions.solid');
			return hasOwnBlur() ? t('regions.value', { opacity, blur }) : percent(opacity);
		},
		items: [
			{
				name: t('region.enabled'),
				desc: t(id === 'tabs' ? 'region.tabsEnabled.desc' : 'region.enabled.desc'),
				control: { type: 'toggle', key: `${key}.enabled` },
			},
			{
				name: t('region.opacity'),
				desc: t('region.opacity.desc'),
				visible: enabled,
				control: slider(`${key}.opacity`, LIMITS.opacity, percent),
			},
			liveNote(context, {
				name: t('region.raised'),
				visible: () => raisedTo() !== undefined,
				text: () => t('region.raised.desc', { value: raisedTo() ?? '', chosen: context.look.regions[id].opacity }),
			}),
			{
				name: t('region.blur'),
				desc: t('region.blur.desc'),
				visible: () => enabled() && hasOwnBlur(),
				control: slider(`${key}.blur`, LIMITS.blur, pixels),
			},
			lightEffectsRow(context, () => enabled() && hasOwnBlur()),
			note(
				t(id === 'tabs' ? 'region.tabsBlur' : 'region.systemBlur'),
				t(id === 'tabs' ? 'region.tabsBlur.desc' : 'region.systemBlur.desc'),
				() => enabled() && !hasOwnBlur(),
			),
			{
				...optionalColorRow(context, {
					name: t('region.tintLight'),
					desc: t('region.tintLight.desc'),
					key: `${key}.tint.light`,
					themeColor: () => themeColor(context, 'light', role),
				}),
				visible: enabled,
			},
			{
				...optionalColorRow(context, {
					name: t('region.tintDark'),
					desc: t('region.tintDark.desc'),
					key: `${key}.tint.dark`,
					themeColor: () => themeColor(context, 'dark', role),
				}),
				visible: enabled,
			},
			{
				name: t('region.copy'),
				desc: t('region.copy.desc'),
				action: () => {
					context.replaceLook(copyRegion(context.look, id));
					new Notice(t('region.copied'));
				},
			},
		],
	};
}

/** Which regions are styled at all stays as it is. The tab bar shows no blur, so it neither gives nor takes one. */
function copyRegion(look: Look, source: RegionId): Look {
	const { opacity, blur, tint } = look.regions[source];
	const regions = { ...look.regions };
	for (const id of REGION_IDS) {
		const keepBlur = source === 'tabs' || id === 'tabs';
		regions[id] = { ...regions[id], opacity, tint: { ...tint }, blur: keepBlur ? regions[id].blur : blur };
	}
	return { ...look, regions };
}
