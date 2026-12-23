import { REGION_IDS, defaultLook, type Look, type RegionId, type RegionLook, type SchemeColors, type SchemePair } from './model';

/** The looks that ship with the plugin, each written as its difference from the default look. */

export const BUILTIN_LOOK_IDS = [
	'plain',
	'aurora-glass',
	'clear-desk',
	'lagoon-cards',
	'midnight-focus',
	'blossom',
	'graphite-minimal',
	'paper-desk',
	'desktop-glass',
] as const;
export type BuiltinLookId = (typeof BUILTIN_LOOK_IDS)[number];

export interface BuiltinLook {
	id: BuiltinLookId;
	look: Look;
}

interface Changes {
	glass?: Partial<Look['glass']>;
	wallpaper?: Partial<Look['wallpaper']>;
	opacity?: Partial<Record<RegionId, number>>;
	/** One radius for every region. */
	blur?: number;
	tint?: Partial<Record<RegionId, Partial<RegionLook['tint']>>>;
	shape?: Partial<Look['shape']>;
	colors?: Partial<SchemePair<Partial<SchemeColors>>>;
	type?: Partial<Look['type']>;
	visibility?: Partial<Look['visibility']>;
}

function design({ glass, wallpaper, opacity, blur, tint, shape, colors, type, visibility }: Changes): Look {
	const base = defaultLook();
	const regions = { ...base.regions };
	for (const id of REGION_IDS) {
		const region = base.regions[id];
		regions[id] = {
			...region,
			opacity: opacity?.[id] ?? region.opacity,
			blur: blur ?? region.blur,
			tint: { ...region.tint, ...tint?.[id] },
		};
	}
	return {
		glass: { ...base.glass, mode: 'wallpaper', ...glass },
		wallpaper: { ...base.wallpaper, ...wallpaper },
		regions,
		shape: { ...base.shape, ...shape },
		colors: { light: { ...base.colors.light, ...colors?.light }, dark: { ...base.colors.dark, ...colors?.dark } },
		type: { ...base.type, ...type },
		visibility: { ...base.visibility, ...visibility },
	};
}

const LOOKS: Record<BuiltinLookId, Look> = {
	plain: defaultLook(),

	'aurora-glass': design({}),

	'clear-desk': design({
		glass: { saturation: 100, highlight: 10, shadow: 15 },
		wallpaper: { builtin: 'mist', dim: 50 },
		opacity: {
			ribbon: 82,
			sidebarLeft: 86,
			sidebarRight: 86,
			tabs: 40,
			editor: 95,
			statusBar: 86,
			menus: 90,
			palette: 92,
			dialogs: 94,
			settings: 94,
		},
		blur: 12,
	}),

	'lagoon-cards': design({
		glass: { saturation: 140, highlight: 40, shadow: 50 },
		wallpaper: { builtin: 'lagoon', dim: 15 },
		opacity: { ribbon: 50, sidebarLeft: 58, sidebarRight: 58, tabs: 20, editor: 78, statusBar: 50 },
		shape: { layout: 'cards', gap: 12, corners: 150 },
	}),

	'midnight-focus': design({
		glass: { saturation: 110, highlight: 10, shadow: 30 },
		wallpaper: { builtin: 'dusk', dim: 75 },
		opacity: { ribbon: 30, sidebarLeft: 45, sidebarRight: 45, tabs: 0, editor: 88, statusBar: 30 },
		blur: 32,
		tint: {
			ribbon: { dark: '#17151f' },
			sidebarLeft: { dark: '#17151f' },
			sidebarRight: { dark: '#17151f' },
			editor: { dark: '#121118' },
			statusBar: { dark: '#17151f' },
		},
		shape: { density: 'comfortable' },
		colors: { light: { accent: '#6b4fb3' }, dark: { accent: '#b9a2f2' } },
		type: { lineHeight: 165, lineWidth: 720 },
		visibility: { ribbon: 'fade', statusBar: 'fade' },
	}),

	blossom: design({
		glass: { saturation: 120, highlight: 60, shadow: 20 },
		wallpaper: { builtin: 'blossom', dim: 10 },
		opacity: { ribbon: 40, sidebarLeft: 48, sidebarRight: 48, tabs: 30, editor: 74, statusBar: 48, menus: 78, palette: 80 },
		blur: 30,
		tint: { editor: { light: '#fff9fb', dark: '#211a1f' } },
		shape: { corners: 180, outline: 0, density: 'comfortable' },
		colors: { light: { accent: '#c2447f' }, dark: { accent: '#f29bc1' } },
	}),

	'graphite-minimal': design({
		glass: { saturation: 70, highlight: 0, shadow: 0 },
		wallpaper: { builtin: 'graphite', dim: 40 },
		opacity: { ribbon: 60, sidebarLeft: 70, sidebarRight: 70, tabs: 0, editor: 90, statusBar: 70, menus: 86, palette: 88, dialogs: 90, settings: 90 },
		blur: 14,
		shape: { corners: 40, density: 'compact' },
		colors: { light: { accent: '#5a6270' }, dark: { accent: '#a9b1bd' } },
		visibility: { navButtons: 'fade', tabActions: 'fade' },
	}),

	'paper-desk': design({
		glass: { saturation: 100, highlight: 15, shadow: 30 },
		wallpaper: { builtin: 'paper', dim: 0 },
		opacity: { ribbon: 35, sidebarLeft: 40, sidebarRight: 40, tabs: 15, editor: 92, statusBar: 40, menus: 90, palette: 92, dialogs: 94, settings: 94 },
		blur: 8,
		tint: { editor: { light: '#fffcf4' } },
		shape: { layout: 'cards', gap: 8, corners: 60 },
		colors: { light: { accent: '#9a5b1f' }, dark: { accent: '#e0a667' } },
		type: { lineHeight: 175 },
	}),

	// Opaque enough that the readability guard has nothing to raise in front of a black or white desktop.
	'desktop-glass': design({
		glass: { mode: 'native', windowsMaterial: 'acrylic', macMaterial: 'under-window', highlight: 20, shadow: 50 },
		wallpaper: { builtin: 'mist', dim: 10 },
		opacity: { ribbon: 62, sidebarLeft: 64, sidebarRight: 64, tabs: 15, editor: 74, statusBar: 94, menus: 72, palette: 76, settings: 78 },
		blur: 36,
	}),
};

export const BUILTIN_LOOKS: readonly BuiltinLook[] = BUILTIN_LOOK_IDS.map((id) => ({ id, look: LOOKS[id] }));
