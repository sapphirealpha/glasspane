import {
	FLOATING_REGIONS,
	REGION_IDS,
	VISIBILITY_TARGETS,
	type BuiltinWallpaper,
	type FloatingRegionId,
	type GlassMode,
	type Look,
	type PerformanceLevel,
	type ReadabilityLevel,
	type RegionId,
} from '../settings/model';
import { BLACK, WHITE, hexToRgb, mix, opacityFloor, readableOn, rgbToHex, rgbToHsl, type Rgb } from './color';

/**
 * Turns a `Look` into body classes and `--gp-*` custom properties. This is a pure
 * function: styles.css holds every rule, so nothing here produces CSS text beyond
 * property values, and the whole mapping can be unit tested without a DOM.
 */

export interface ThemeColors {
	text: Rgb;
	/** `--background-primary` */
	background: Rgb;
	/** `--background-secondary` */
	surface: Rgb;
}

export interface CompileEnv {
	dark: boolean;
	/** The theme's own colours, without the look's overrides. */
	theme: ThemeColors;
	/** The window material was requested, is supported here, and is allowed on this device. */
	nativeAvailable: boolean;
	performance: PerformanceLevel;
	/** The system asks for reduced transparency and the user lets it decide. */
	reduceTransparency: boolean;
	readability: ReadabilityLevel;
	/** Resource URL of the wallpaper image, or null when there is none. */
	wallpaperUrl: string | null;
	/** Darkest and lightest colours sampled from the wallpaper image, when known. */
	wallpaperExtremes: readonly Rgb[] | null;
}

export interface FrostSpec {
	blur: number;
	/** Opaque base colour laid under the blurred content. */
	color: string;
}

export interface CompiledLook {
	mode: GlassMode;
	classes: string[];
	vars: Record<string, string>;
	/** SVG blur filters needed by floating panels in native mode, else null. */
	frost: Record<FloatingRegionId, FrostSpec> | null;
	/** Regions shown more solid than asked, to stay readable, with the opacity in use. */
	raised: Partial<Record<RegionId, number>>;
}

/** Without blur, sharp text behind a floating panel would compete with its content. */
const UNBLURRED_OPACITY = 94;

const DEFAULT_RADII = { s: 4, m: 8, l: 12, xl: 24 } as const;

export const RATIOS: Record<Exclude<ReadabilityLevel, 'off'>, { reading: number; chrome: number }> = {
	relaxed: { reading: 3, chrome: 2 },
	standard: { reading: 4.5, chrome: 3 },
	strict: { reading: 7, chrome: 4.5 },
};

/** Lightest and darkest stops of the wallpapers in styles.css. Keep both in sync. */
export const BUILTIN_EXTREMES: Record<BuiltinWallpaper, { light: readonly [string, string]; dark: readonly [string, string] }> = {
	aurora: { light: ['#8fd6c8', '#e6f1ff'], dark: ['#0b1026', '#2f7f86'] },
	dusk: { light: ['#e8a6b8', '#fdeedd'], dark: ['#1a1030', '#8a4a6d'] },
	lagoon: { light: ['#7cc4e8', '#e4f7fb'], dark: ['#04161f', '#17697f'] },
	ember: { light: ['#f0b08a', '#fff2e2'], dark: ['#1b0d0a', '#8c4526'] },
	mist: { light: ['#b9c6d6', '#f6f8fb'], dark: ['#12161d', '#46566b'] },
	graphite: { light: ['#c3c7cc', '#f3f4f6'], dark: ['#0e0f12', '#3a3e46'] },
	blossom: { light: ['#f3b5cf', '#fff1f6'], dark: ['#1d0f1a', '#7d4468'] },
	paper: { light: ['#e2d6c0', '#fbf6ec'], dark: ['#171410', '#4b4234'] },
};

export function kebab(name: string): string {
	return name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
}

function isFloating(id: RegionId): id is FloatingRegionId {
	return (FLOATING_REGIONS as readonly RegionId[]).includes(id);
}

function round(value: number): number {
	return Math.round(value * 100) / 100;
}

/** Resource URLs come from the app, but the file name inside them comes from the user. */
export function cssUrl(url: string): string {
	const escaped = url.replace(/["\\\n\r\f()<>]/g, (char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`);
	return `url("${escaped}")`;
}

/** Text and background as they show, which is the theme's unless the look replaces them. */
export function shownColors(look: Look, { dark, theme }: Pick<CompileEnv, 'dark' | 'theme'>): ThemeColors {
	const colors = look.colors[dark ? 'dark' : 'light'];
	return {
		text: colors.text ? hexToRgb(colors.text) : theme.text,
		background: colors.background ? hexToRgb(colors.background) : theme.background,
		surface: colors.surface ? hexToRgb(colors.surface) : theme.surface,
	};
}

function resolveMode(look: Look, env: CompileEnv): GlassMode {
	if (env.reduceTransparency) return 'off';
	// A preset made on another system should still look like glass, so fall back to the wallpaper.
	if (look.glass.mode === 'native' && !env.nativeAvailable) return 'wallpaper';
	return look.glass.mode;
}

function wallpaperBackdrops(look: Look, env: CompileEnv, background: Rgb): Rgb[] {
	const { kind, builtin, gradient, dim } = look.wallpaper;
	let stops: readonly Rgb[];
	if (kind === 'image' && env.wallpaperUrl !== null) stops = env.wallpaperExtremes ?? [BLACK, WHITE];
	else if (kind === 'gradient') stops = [gradient.from, gradient.via, gradient.to].map(hexToRgb);
	else stops = BUILTIN_EXTREMES[builtin][env.dark ? 'dark' : 'light'].map(hexToRgb);
	return stops.map((stop) => mix(background, stop, dim / 100));
}

export function compileLook(look: Look, env: CompileEnv): CompiledLook {
	const classes = ['glasspane'];
	const vars: Record<string, string> = {};
	const raised: CompiledLook['raised'] = {};
	const mode = resolveMode(look, env);
	const colors = look.colors[env.dark ? 'dark' : 'light'];
	const { text, background, surface } = shownColors(look, env);

	compileColors();
	compileShape();
	compileType();
	for (const target of VISIBILITY_TARGETS) {
		const state = look.visibility[target];
		if (state !== 'show') classes.push(`gp-${state}-${kebab(target)}`);
	}
	const frost = mode === 'off' ? null : compileGlass();
	return { mode, classes, vars, frost, raised };

	function compileColors(): void {
		// Colours are chosen for one scheme. Plugins that draw for both read them from a copy of the page in the other one.
		if (colors.background || colors.surface || colors.text || colors.accent) classes.push(env.dark ? 'gp-for-dark' : 'gp-for-light');
		if (colors.background) {
			classes.push('gp-c-background');
			vars['--gp-background'] = colors.background;
			vars['--gp-background-alt'] = rgbToHex(mix(text, background, 0.04));
		}
		if (colors.surface) {
			classes.push('gp-c-surface');
			vars['--gp-surface'] = colors.surface;
			vars['--gp-surface-alt'] = rgbToHex(mix(text, surface, 0.05));
		}
		if (colors.text) {
			classes.push('gp-c-text');
			vars['--gp-text'] = colors.text;
			vars['--gp-text-muted'] = rgbToHex(mix(text, background, 0.7));
			vars['--gp-text-faint'] = rgbToHex(mix(text, background, 0.45));
		}
		if (colors.accent) {
			const accent = hexToRgb(colors.accent);
			const { h, s, l } = rgbToHsl(accent);
			classes.push('gp-c-accent');
			vars['--gp-accent'] = colors.accent;
			vars['--gp-accent-hover'] = rgbToHex(mix(env.dark ? WHITE : BLACK, accent, 0.14));
			vars['--gp-on-accent'] = rgbToHex(readableOn(accent));
			vars['--gp-accent-h'] = String(round(h));
			vars['--gp-accent-s'] = `${round(s)}%`;
			vars['--gp-accent-l'] = `${round(l)}%`;
		}
	}

	function compileShape(): void {
		const { layout, gap, corners, outline, density } = look.shape;
		if (corners !== 100) {
			classes.push('gp-corners');
			for (const [size, px] of Object.entries(DEFAULT_RADII)) vars[`--gp-radius-${size}`] = `${round((px * corners) / 100)}px`;
		}
		if (layout === 'cards') {
			classes.push('gp-cards');
			vars['--gp-gap'] = `${gap}px`;
		}
		if (layout === 'cards' || mode !== 'off') vars['--gp-outline'] = `${outline}px`;
		if (density !== 'theme') classes.push(`gp-density-${density}`);
	}

	function compileType(): void {
		const { interfaceFont, textFont, monospaceFont, textSize, lineHeight, lineWidth } = look.type;
		const font = (name: string, value: string): void => {
			if (!value) return;
			classes.push(`gp-font-${name}`);
			vars[`--gp-font-${name}`] = `"${value}"`;
		};
		font('interface', interfaceFont);
		font('text', textFont);
		font('monospace', monospaceFont);
		if (textSize > 0) {
			classes.push('gp-text-size');
			vars['--gp-text-size'] = `${textSize}px`;
		}
		if (lineHeight > 0) {
			classes.push('gp-line-height');
			vars['--gp-line-height'] = String(lineHeight / 100);
		}
		if (lineWidth > 0) {
			classes.push('gp-line-width');
			vars['--gp-line-width'] = `${lineWidth}px`;
		}
	}

	function compileGlass(): CompiledLook['frost'] {
		const { glass, wallpaper, regions } = look;
		const native = mode === 'native';
		const full = env.performance === 'full';
		classes.push('gp-glass', native ? 'gp-native' : 'gp-wallpaper');
		if (full) classes.push(native ? 'gp-frost' : 'gp-blur');
		vars['--gp-saturate'] = `${glass.saturation}%`;
		vars['--gp-edge'] = `${round(glass.highlight * 0.4)}%`;
		vars['--gp-shadow'] = `${round(glass.shadow * 0.5)}%`;
		if (!native) compileWallpaper();

		const anything = [BLACK, WHITE];
		const behindPanes = native ? anything : wallpaperBackdrops(look, env, background);
		const frostSpecs = {} as Record<FloatingRegionId, FrostSpec>;
		for (const id of REGION_IDS) {
			const region = regions[id];
			const name = kebab(id);
			const tint = region.tint[env.dark ? 'dark' : 'light'];
			const reading = id === 'editor' || id === 'palette' || id === 'dialogs' || id === 'settings';
			const base = tint ? hexToRgb(tint) : reading ? background : surface;
			if (isFloating(id)) frostSpecs[id] = { blur: region.blur, color: rgbToHex(base) };
			if (!region.enabled) continue;

			let opacity = region.opacity;
			// Tabs lie on their pane, which is checked itself.
			if (env.readability !== 'off' && id !== 'tabs') {
				const ratios = RATIOS[env.readability];
				// Floating panels cover notes, and a note can hold a white page or a black picture.
				const backdrops = isFloating(id) ? anything : behindPanes;
				const floor = opacityFloor(text, base, backdrops, reading ? ratios.reading : ratios.chrome);
				opacity = Math.max(opacity, floor);
			}
			// The status bar floats over the note too, but has no blur of its own in native mode.
			const unblurred = isFloating(id) ? !full : id === 'statusBar' && (native || !full);
			if (unblurred) opacity = Math.max(opacity, UNBLURRED_OPACITY);
			if (opacity > region.opacity) raised[id] = opacity;

			classes.push(`gp-r-${name}`);
			vars[`--gp-${name}-opacity`] = `${opacity}%`;
			// Tabs share the blur of the pane they belong to.
			if (id !== 'tabs') vars[`--gp-${name}-blur`] = `${region.blur}px`;
			if (tint) vars[`--gp-${name}-tint`] = tint;
		}
		return native && full ? frostSpecs : null;

		function compileWallpaper(): void {
			// Light mode drops live blur, so soften the wallpaper itself once instead.
			const blur = full ? wallpaper.blur : Math.max(wallpaper.blur, regions.editor.blur);
			vars['--gp-wall-dim'] = `${wallpaper.dim}%`;
			vars['--gp-wall-blur'] = `${blur}px`;
			if (wallpaper.kind === 'image' && env.wallpaperUrl !== null) {
				classes.push(`gp-wall-${wallpaper.fit}`);
				vars['--gp-wall'] = cssUrl(env.wallpaperUrl);
			} else if (wallpaper.kind === 'gradient') {
				const { from, via, to, angle } = wallpaper.gradient;
				vars['--gp-wall'] = `linear-gradient(${angle}deg, ${from}, ${via}, ${to})`;
			} else {
				classes.push(`gp-wall-${wallpaper.builtin}`);
			}
		}
	}
}
