import type { SettingDefinitionControl, SettingDefinitionGroup, SettingDefinitionPage } from 'obsidian';
import { t } from '../i18n';
import { DENSITIES, LAYOUTS, LIMITS, VISIBILITY_STATES, VISIBILITY_TARGETS } from '../settings/model';
import { sanitizeFont } from '../settings/sanitize';
import type { SettingsContext } from './context';
import { choice, optionalColorRow, optionalNumberRow, percent, pixels, slider } from './rows';
import { themeColor, type Scheme } from './theme-color';

const COLOR_ROLES = ['accent', 'background', 'surface', 'text'] as const;
const FONTS = ['interfaceFont', 'textFont', 'monospaceFont'] as const;

export function shapePage(context: SettingsContext): SettingDefinitionPage {
	const cards = (): boolean => context.look.shape.layout === 'cards';
	return {
		type: 'page',
		name: t('shape.title'),
		desc: t('shape.desc'),
		items: [
			{
				name: t('shape.layout'),
				desc: t('shape.layout.desc'),
				control: choice('look.shape.layout', LAYOUTS, (layout) => t(`shape.layout.${layout}`)),
			},
			{
				name: t('shape.gap'),
				desc: t('shape.gap.desc'),
				visible: cards,
				control: slider('look.shape.gap', LIMITS.gap, pixels),
			},
			{
				name: t('shape.corners'),
				desc: t('shape.corners.desc'),
				control: slider('look.shape.corners', LIMITS.corners, percent),
			},
			{
				name: t('shape.outline'),
				desc: t('shape.outline.desc'),
				visible: () => cards() || context.mode !== 'off',
				control: slider('look.shape.outline', LIMITS.outline, pixels),
			},
			{
				name: t('shape.density'),
				desc: t('shape.density.desc'),
				control: choice('look.shape.density', DENSITIES, (density) => t(`shape.density.${density}`)),
			},
		],
	};
}

export function colorsPage(context: SettingsContext): SettingDefinitionPage {
	return {
		type: 'page',
		name: t('colors.title'),
		desc: t('colors.desc'),
		items: [schemeGroup(context, 'light'), schemeGroup(context, 'dark')],
	};
}

function schemeGroup(context: SettingsContext, scheme: Scheme): SettingDefinitionGroup {
	return {
		type: 'group',
		heading: t(`colors.${scheme}`),
		items: COLOR_ROLES.map((role) =>
			optionalColorRow(context, {
				name: t(`colors.${role}`),
				desc: t(`colors.${role}.desc`),
				key: `look.colors.${scheme}.${role}`,
				themeColor: () => themeColor(context, scheme, role),
			}),
		),
	};
}

export function typePage(context: SettingsContext): SettingDefinitionPage {
	return {
		type: 'page',
		name: t('type.title'),
		desc: t('type.desc'),
		items: [
			...FONTS.map((font): SettingDefinitionControl => ({
				name: t(`type.${font}`),
				desc: t(`type.${font}.desc`),
				control: {
					type: 'text',
					key: `look.type.${font}`,
					placeholder: t('common.followsTheme'),
					validate: (value) => (value.trim() && !sanitizeFont(value) ? t('type.font.invalid') : undefined),
				},
			})),
			optionalNumberRow(context, {
				name: t('type.textSize'),
				desc: t('type.textSize.desc'),
				key: 'look.type.textSize',
				range: LIMITS.textSize,
				rest: 16,
				follows: 'app',
				format: pixels,
			}),
			optionalNumberRow(context, {
				name: t('type.lineHeight'),
				desc: t('type.lineHeight.desc'),
				key: 'look.type.lineHeight',
				range: LIMITS.lineHeight,
				rest: 150,
				follows: 'theme',
				format: (value) => String(value / 100),
			}),
			optionalNumberRow(context, {
				name: t('type.lineWidth'),
				desc: t('type.lineWidth.desc'),
				key: 'look.type.lineWidth',
				range: LIMITS.lineWidth,
				rest: 700,
				follows: 'theme',
				format: pixels,
			}),
		],
	};
}

export function visibilityPage(): SettingDefinitionPage {
	return {
		type: 'page',
		name: t('visibility.title'),
		desc: t('visibility.desc'),
		items: VISIBILITY_TARGETS.map((target): SettingDefinitionControl => ({
			name: t(`visibility.${target}`),
			desc: t(`visibility.${target}.desc`),
			control: choice(`look.visibility.${target}`, VISIBILITY_STATES, (state) => t(`visibility.${state}`)),
		})),
	};
}
