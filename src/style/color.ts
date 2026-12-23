export interface Rgb {
	r: number;
	g: number;
	b: number;
}

export const BLACK: Rgb = { r: 0, g: 0, b: 0 };
export const WHITE: Rgb = { r: 255, g: 255, b: 255 };

export function hexToRgb(hex: string): Rgb {
	const value = Number.parseInt(hex.slice(1), 16);
	return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function rgbToHex({ r, g, b }: Rgb): string {
	return `#${[r, g, b].map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

/** `amount` of `top` over `bottom`, 0 to 1, in sRGB like the compositor does it. */
export function mix(top: Rgb, bottom: Rgb, amount: number): Rgb {
	const blend = (a: number, b: number): number => a * amount + b * (1 - amount);
	return { r: blend(top.r, bottom.r), g: blend(top.g, bottom.g), b: blend(top.b, bottom.b) };
}

function linear(channel: number): number {
	const value = channel / 255;
	return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2 relative luminance. */
export function luminance({ r, g, b }: Rgb): number {
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast of many colours with one that stays the same, whose luminance is worked out only once. */
export function contrastWith(fixed: Rgb): (color: Rgb) => number {
	const own = luminance(fixed) + 0.05;
	return (color) => {
		const other = luminance(color) + 0.05;
		return Math.max(own, other) / Math.min(own, other);
	};
}

export function contrast(a: Rgb, b: Rgb): number {
	return contrastWith(a)(b);
}

/** Black or white, whichever reads better on the given colour. */
export function readableOn(color: Rgb): Rgb {
	return contrast(BLACK, color) >= contrast(WHITE, color) ? BLACK : WHITE;
}

/**
 * The lowest surface opacity (0 to 100) at which `text` still reaches `ratio`
 * when the least favourable of `backdrops` shines through `surface`. If even the
 * solid surface misses the ratio the theme is the limit, not the glass, so the
 * target drops to what the solid surface achieves.
 */
export function opacityFloor(text: Rgb, surface: Rgb, backdrops: readonly Rgb[], ratio: number): number {
	const target = Math.min(ratio, contrast(text, surface));
	const passes = (percent: number): boolean =>
		backdrops.every((backdrop) => contrast(text, mix(surface, backdrop, percent / 100)) >= target - 1e-9);
	let floor = 100;
	while (floor > 0 && passes(floor - 1)) floor -= 1;
	return floor;
}

export function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
	const [red, green, blue] = [r / 255, g / 255, b / 255];
	const max = Math.max(red, green, blue);
	const min = Math.min(red, green, blue);
	const delta = max - min;
	const l = (max + min) / 2;
	if (delta === 0) return { h: 0, s: 0, l: l * 100 };
	const s = delta / (1 - Math.abs(2 * l - 1));
	let h: number;
	if (max === red) h = ((green - blue) / delta) % 6;
	else if (max === green) h = (blue - red) / delta + 2;
	else h = (red - green) / delta + 4;
	return { h: (h * 60 + 360) % 360, s: s * 100, l: l * 100 };
}
