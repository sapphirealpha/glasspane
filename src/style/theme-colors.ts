import type { SchemePair } from '../settings/model';
import { hexToRgb, rgbToHex, type Rgb } from './color';
import type { ThemeColors } from './compile';

/**
 * Themes write colours in any CSS syntax, including oklch() and color-mix(). A
 * one-pixel canvas resolves all of them the way the renderer does.
 */

/** Obsidian's defaults, also the best guess for the scheme that is not showing. */
const FALLBACK: SchemePair<ThemeColors> = {
	light: { text: hexToRgb('#222222'), background: hexToRgb('#ffffff'), surface: hexToRgb('#f6f6f6') },
	dark: { text: hexToRgb('#dadada'), background: hexToRgb('#1e1e1e'), surface: hexToRgb('#262626') },
};

const OVERRIDE_CLASSES = ['gp-c-background', 'gp-c-surface', 'gp-c-text'];

export class ThemeColorReader {
	private context: CanvasRenderingContext2D | null = null;
	private known: Partial<SchemePair<ThemeColors>> = {};

	constructor(private readonly doc: Document) {}

	/** Call when the theme, a snippet or the scheme may have changed. */
	forget(): void {
		this.known = {};
	}

	/** The theme's own colours, even while a look overrides them. */
	schemes(): SchemePair<ThemeColors> {
		const current = this.doc.body.classList.contains('theme-dark') ? 'dark' : 'light';
		this.known[current] ??= this.read(FALLBACK[current]);
		return { light: this.known.light ?? FALLBACK.light, dark: this.known.dark ?? FALLBACK.dark };
	}

	accent(): string | null {
		const style = (this.doc.defaultView ?? window).getComputedStyle(this.doc.body);
		const color = this.resolve(style.getPropertyValue('--interactive-accent').trim());
		return color && rgbToHex(color);
	}

	private read(fallback: ThemeColors): ThemeColors {
		const { body } = this.doc;
		// Lifting the overrides for the length of this call forces a style pass, but nothing is painted.
		const lifted = OVERRIDE_CLASSES.filter((name) => body.classList.contains(name));
		body.classList.remove(...lifted);
		const style = (this.doc.defaultView ?? window).getComputedStyle(body);
		const resolve = (name: string): Rgb | null => this.resolve(style.getPropertyValue(name).trim());
		const colors = {
			text: resolve('--text-normal') ?? fallback.text,
			background: resolve('--background-primary') ?? fallback.background,
			surface: resolve('--background-secondary') ?? fallback.surface,
		};
		body.classList.add(...lifted);
		return colors;
	}

	private resolve(value: string): Rgb | null {
		if (!value || !CSS.supports('color', value)) return null;
		this.context ??= createEl('canvas', { attr: { width: '1', height: '1' } }).getContext('2d', { willReadFrequently: true });
		if (!this.context) return null;
		this.context.clearRect(0, 0, 1, 1);
		this.context.fillStyle = value;
		this.context.fillRect(0, 0, 1, 1);
		const [r = 0, g = 0, b = 0, a = 0] = this.context.getImageData(0, 0, 1, 1).data;
		return a === 255 ? { r, g, b } : null;
	}
}
