import { luminance, type Rgb } from './color';

/** Colour range of a wallpaper image, so readability is judged against the real picture. */

const SAMPLE_SIZE = 24;
/** Skip this share of pixels at both ends: a few sparkles should not force solid panes. */
const TRIM = 0.02;

export function extremesOf(pixels: Uint8ClampedArray, trim = TRIM): Rgb[] {
	const colors: { color: Rgb; light: number }[] = [];
	for (let index = 0; index + 3 < pixels.length; index += 4) {
		if ((pixels[index + 3] ?? 0) < 128) continue;
		const color = { r: pixels[index] ?? 0, g: pixels[index + 1] ?? 0, b: pixels[index + 2] ?? 0 };
		colors.push({ color, light: luminance(color) });
	}
	colors.sort((a, b) => a.light - b.light);
	const skip = Math.floor(colors.length * trim);
	const darkest = colors[skip];
	const lightest = colors[colors.length - 1 - skip];
	return darkest && lightest ? [darkest.color, lightest.color] : [];
}

/** Resolves to null when the image cannot be loaded or read. */
export async function sampleWallpaper(url: string): Promise<Rgb[] | null> {
	try {
		const image = new Image();
		image.src = url;
		await image.decode();
		const context = createEl('canvas', { attr: { width: String(SAMPLE_SIZE), height: String(SAMPLE_SIZE) } }).getContext('2d');
		if (!context) return null;
		context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
		const extremes = extremesOf(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data);
		return extremes.length > 0 ? extremes : null;
	} catch (error) {
		console.warn('Glasspane: the wallpaper image could not be read', error);
		return null;
	}
}
