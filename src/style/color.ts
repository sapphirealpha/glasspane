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

/** Every colour of a wallpaper is asked about many times over, and a power takes long. Between two of these steps a straight line is less than one part in a million off. */
const LINEAR_STEPS = 4;
const LINEAR = Float64Array.from({ length: 255 * LINEAR_STEPS + 1 }, (_, step) => {
	const value = step / LINEAR_STEPS / 255;
	return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});

/** Light of a channel, 0 to 1, on a scale where twice the number is twice the light. */
export function linear(channel: number): number {
	const at = Math.min(255, Math.max(0, channel)) * LINEAR_STEPS;
	const step = Math.trunc(at);
	const from = LINEAR[step] ?? 0;
	return from + ((LINEAR[step + 1] ?? 1) - from) * (at - step);
}

/**
 * A colour by lightness (0 to 1), chroma and hue (radians) in the OKLab space,
 * where steps of the same size look the same to the eye. RGB and HSL do not have
 * that: a yellow and a blue of the same HSL lightness are far apart.
 */
export interface Oklch {
	l: number;
	c: number;
	h: number;
}

/** Lightness, and how far a colour leans to red against green and to yellow against blue. The channels are linear light, 0 to 1. */
export function oklabOf(red: number, green: number, blue: number): [number, number, number] {
	const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
	const middle = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
	const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
	return [
		0.2104542553 * long + 0.793617785 * middle - 0.0040720468 * short,
		1.9779984951 * long - 2.428592205 * middle + 0.4505937099 * short,
		0.0259040371 * long + 0.7827717662 * middle - 0.808675766 * short,
	];
}

export function rgbToOklch({ r, g, b }: Rgb): Oklch {
	const [l, a, yellow] = oklabOf(linear(r), linear(g), linear(b));
	return { l, c: Math.hypot(a, yellow), h: Math.atan2(yellow, a) };
}

/** The colour on a screen. Where no screen has it, it gives up as much chroma as it must and keeps its lightness and hue. */
export function oklchToRgb({ l, c, h }: Oklch): Rgb {
	const channels = (chroma: number): [number, number, number] => {
		const [a, b] = [chroma * Math.cos(h), chroma * Math.sin(h)];
		const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
		const middle = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
		const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
		return [
			4.0767416621 * long - 3.3077115913 * middle + 0.2309699292 * short,
			-1.2684380046 * long + 2.6097574011 * middle - 0.3413193965 * short,
			-0.0041960863 * long - 0.7034186147 * middle + 1.707614701 * short,
		];
	};
	const exists = (chroma: number): boolean => channels(chroma).every((value) => value >= -1e-4 && value <= 1 + 1e-4);
	let [low, high] = [0, c];
	if (!exists(c)) {
		for (let step = 0; step < 12; step++) {
			const middle = (low + high) / 2;
			if (exists(middle)) low = middle;
			else high = middle;
		}
		high = low;
	}
	const [r, g, b] = channels(high).map((value) => {
		const light = Math.min(1, Math.max(0, value));
		return 255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055);
	});
	return { r: r ?? 0, g: g ?? 0, b: b ?? 0 };
}

/** WCAG 2 relative luminance. */
export function luminance({ r, g, b }: Rgb): number {
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast of many colours with one that stays the same, whose luminance is worked out only once. */
export function contrastWith(fixed: Rgb): (color: Rgb) => number {
	const against = contrastAgainst(fixed);
	return (color) => against(luminance(color));
}

/** The same for the luminance of the other colour. */
export function contrastAgainst(fixed: Rgb): (light: number) => number {
	const own = luminance(fixed) + 0.05;
	return (light) => (light + 0.05 > own ? (light + 0.05) / own : own / (light + 0.05));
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
