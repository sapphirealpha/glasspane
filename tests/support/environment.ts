import { withPath } from '../../src/settings/path';
import {
	BUILTIN_WALLPAPERS,
	DENSITIES,
	GLASS_MODES,
	LAYOUTS,
	REGION_IDS,
	VISIBILITY_STATES,
	VISIBILITY_TARGETS,
	WALLPAPER_FITS,
	defaultLook,
	type Look,
	type SchemeColors,
} from '../../src/settings/model';
import { hexToRgb } from '../../src/style/color';
import type { CompileEnv, ThemeColors } from '../../src/style/compile';

function theme(text: string, background: string, surface: string): ThemeColors {
	return { text: hexToRgb(text), background: hexToRgb(background), surface: hexToRgb(surface) };
}

/** Colours most light and dark themes stay close to. */
export const USUAL_THEME = {
	light: theme('#222222', '#ffffff', '#f6f6f6'),
	dark: theme('#dadada', '#1e1e1e', '#262626'),
};

/** Text that barely reads on its own surface, so that the readability guard has work to do. */
export const FAINT_THEME = {
	light: theme('#6a6a6a', '#ffffff', '#dfe6ee'),
	dark: theme('#8f8f8f', '#101010', '#2b2430'),
};

export function environment(changes: Partial<CompileEnv> = {}): CompileEnv {
	const dark = changes.dark ?? false;
	return {
		dark,
		theme: USUAL_THEME[dark ? 'dark' : 'light'],
		nativeAvailable: true,
		performance: 'full',
		reduceTransparency: false,
		readability: 'standard',
		wallpaperUrl: null,
		wallpaperExtremes: null,
		...changes,
	};
}

export function change(look: Look, changes: Record<string, unknown>): Look {
	return Object.entries(changes).reduce((current, [path, value]) => withPath(current, path, value), look);
}

/** The default leaves the window alone, so tests about window glass start from here. */
export function glassLook(): Look {
	return change(defaultLook(), { 'glass.mode': 'wallpaper' });
}

export function withOpacity(look: Look, opacity: number): Look {
	return change(look, Object.fromEntries(REGION_IDS.map((id) => [`regions.${id}.opacity`, opacity])));
}

/** Everything that can be set is set, and nothing is left at its default. */
export function fullyChangedLook(): Look {
	const colors: SchemeColors = { accent: '#c2447f', background: '#fafafa', surface: '#eeeeee', text: '#333333' };
	return change(withOpacity(glassLook(), 5), {
		...Object.fromEntries(REGION_IDS.map((id) => [`regions.${id}.tint`, { light: '#ffeedd', dark: '#221100' }])),
		...Object.fromEntries(VISIBILITY_TARGETS.map((id) => [`visibility.${id}`, 'fade'])),
		'shape.layout': 'cards',
		'shape.corners': 50,
		'shape.density': 'compact',
		'colors.light': colors,
		'colors.dark': { ...colors, background: '#101010', surface: '#181818', text: '#cccccc' },
		'type.interfaceFont': 'Inter',
		'type.textFont': 'Source Serif 4',
		'type.monospaceFont': 'JetBrains Mono',
		'type.textSize': 17,
		'type.lineHeight': 170,
		'type.lineWidth': 720,
	});
}

/** Looks that together use every option of every choice in the model. */
export function lookVariants(): Look[] {
	const single = (path: string, values: readonly unknown[]): Look[] => values.map((value) => change(glassLook(), { [path]: value }));
	const looks = [
		defaultLook(),
		glassLook(),
		fullyChangedLook(),
		change(glassLook(), Object.fromEntries(REGION_IDS.map((id) => [`regions.${id}.enabled`, false]))),
		...single('wallpaper.kind', ['gradient']),
		...single('wallpaper.builtin', BUILTIN_WALLPAPERS),
		...single('shape.layout', LAYOUTS),
		...single('shape.density', DENSITIES),
		...VISIBILITY_TARGETS.flatMap((id) => single(`visibility.${id}`, VISIBILITY_STATES)),
		...WALLPAPER_FITS.map((fit) => change(glassLook(), { 'wallpaper.kind': 'image', 'wallpaper.image': 'a.png', 'wallpaper.fit': fit })),
	];
	return GLASS_MODES.flatMap((mode) => looks.map((look) => change(look, { 'glass.mode': mode })));
}
