import { linear, luminance, mix, oklabOf, oklchToRgb, rgbToOklch, type Rgb } from '../style/color';
import type { Box } from './framing';

/** What a wallpaper is like, as far as the colour of the text on it is concerned. */
export interface Mood {
	/**
	 * How bright it is on the whole, the way contrast counts brightness. At 0 black
	 * and white text read equally well on it. Above, dark text does better.
	 */
	brightness: number;
	/** The hue that the picture has on the whole, and how colourful that is. */
	overall: Hue;
	/** The hue that catches the eye: much of the picture has it, or it is vivid. */
	striking: Hue;
}

/** What the parts of a window have in common. */
export interface Lead {
	/** Of the whole wallpaper. */
	mood: Mood;
	/** The glass of the page is deep. Null for the page itself, which goes by nothing but the wallpaper behind it. */
	dark: boolean | null;
	/** The shade that the colours of the user's own have been given elsewhere in the window, on glass that is `dark` or is not. They have the same wherever they can. */
	own: { text: Rgb | null; accent: Rgb | null; dark: boolean } | null;
}

/** Radians, and OKLab chroma. */
export interface Hue {
	h: number;
	c: number;
}

/** Colours for one page, taken from its wallpaper. */
export interface Inks {
	/** Light text on deep glass. Otherwise it is dark text on pale glass. */
	dark: boolean;
	text: Rgb;
	/** For headings and links, before anyone has asked whether it reads well enough. */
	accent: Rgb;
	/** The accent as dark or as light as the text. It reads about as well as the text does, and it is still a colour. */
	firm: Rgb;
	/** The colour of the glass without a tint, and of the shadow around the letters. */
	paper: Rgb;
}

/** As many samples say all that there is to say about the mood of a picture. */
const SAMPLES = 12_000;
/** Luminance, with the 0.05 that WCAG adds for stray light, on which black and white have the same contrast. */
const EVEN = Math.sqrt(1.05 * 0.05);
/** Where light text and dark text need equally much shadow and veil, measured on twelve pictures at every exposure. It lies below even, because the pale shadow around dark text does more for it than the deep one around light text. */
const BALANCE = -0.1;
/** As close to that as this neither side has much of an advantage, and the text takes the side of the theme. */
const LEAN = 0.1;
/** How far what lies beside a page goes along with that before it takes the other side. The parts of a window should not differ for nothing. */
const ALONG = 0.25;
/** One bin of the count of hues is ten degrees wide. */
const HUES = 36;
/** Below this chroma a colour is a grey, and its hue says nothing. */
const GREY = 0.02;
/** From this chroma on a colour counts as one in full. */
const VIVID = 0.06;

/**
 * Looks at the part of the picture behind these boxes, which are in its own
 * pixels. A veil in a colour of the user's own counts for the brightness, since
 * text sees the picture through it. The hues are those of the picture alone.
 * A part of a window has the hues of the whole wallpaper (`moodWithin`), so it
 * asks for the brightness alone, which is a quarter of the work: `withHues` is
 * false then, and the hues that come back are those of a grey picture.
 */
export function moodOf(
	{ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>,
	boxes: readonly Box[],
	veil: { tint: Rgb; strength: number } | null = null,
	withHues = true,
): Mood {
	const light = Float64Array.from({ length: 256 }, (_, value) => linear(value));
	const area = boxes.reduce((sum, box) => sum + box.width * box.height, 0);
	const step = Math.max(1, Math.floor(Math.sqrt(area / SAMPLES)));
	const counted = Array.from({ length: HUES }, () => ({ weight: 0, a: 0, b: 0, chroma: 0 }));
	let [count, brightness, sumA, sumB] = [0, 0, 0, 0];
	for (const box of boxes) {
		const [left, right] = [Math.max(0, Math.floor(box.x)), Math.min(width, Math.ceil(box.x + box.width))];
		const [top, bottom] = [Math.max(0, Math.floor(box.y)), Math.min(height, Math.ceil(box.y + box.height))];
		for (let y = top; y < bottom; y += step) {
			for (let x = left; x < right; x += step) {
				const at = (y * width + x) * 4;
				const [red, green, blue] = [light[data[at] ?? 0] ?? 0, light[data[at + 1] ?? 0] ?? 0, light[data[at + 2] ?? 0] ?? 0];
				let glow = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
				if (veil) glow = luminance(mix(veil.tint, { r: data[at] ?? 0, g: data[at + 1] ?? 0, b: data[at + 2] ?? 0 }, veil.strength));
				brightness += Math.log((glow + 0.05) / EVEN);
				count += 1;
				if (!withHues) continue;
				const [, a, b] = oklabOf(red, green, blue);
				sumA += a;
				sumB += b;
				const chroma = Math.hypot(a, b);
				if (chroma < GREY) continue;
				const bin = counted[Math.floor(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * HUES)];
				if (!bin) continue;
				// A small vivid thing catches the eye like a large pale one.
				const weight = chroma ** 2;
				bin.weight += weight;
				bin.a += (a / chroma) * weight;
				bin.b += (b / chroma) * weight;
				bin.chroma += chroma * weight;
			}
		}
	}
	if (count === 0) return { brightness: 0, overall: { h: 0, c: 0 }, striking: { h: 0, c: 0 } };
	return {
		brightness: brightness / count,
		overall: { h: Math.atan2(sumB, sumA), c: Math.hypot(sumA, sumB) / count },
		striking: strikingHue(counted, count),
	};
}

/** The strongest run of three neighbouring bins, since a hue rarely keeps to one. */
function strikingHue(counted: readonly { weight: number; a: number; b: number; chroma: number }[], count: number): Hue {
	let best = { weight: 0, a: 0, b: 0, chroma: 0 };
	counted.forEach((middle, index) => {
		const run = [counted[(index + HUES - 1) % HUES] ?? middle, middle, counted[(index + 1) % HUES] ?? middle];
		const total = { weight: 0, a: 0, b: 0, chroma: 0 };
		for (const bin of run) for (const key of ['weight', 'a', 'b', 'chroma'] as const) total[key] += bin[key];
		if (total.weight > best.weight) best = total;
	});
	// Too little of it to speak of: a grey picture with a speck of red is a grey picture.
	if (best.weight / count < GREY ** 2) return { h: 0, c: 0 };
	return { h: Math.atan2(best.b, best.a), c: best.chroma / best.weight };
}

/** Whether light text suits the picture. Where both do about equally well, the theme decides. */
export function takesLightText({ brightness }: Mood, darkTheme: boolean): boolean {
	return brightness < BALANCE + (darkTheme ? LEAN : -LEAN);
}

/** Every part of a window has the hues of the whole wallpaper, so that there is one set of colours. Only light or dark is asked for each, because a wallpaper can be bright at one end and dark at the other. */
export function moodWithin(own: Mood, { mood, dark }: Pick<Lead, 'mood' | 'dark'>): Mood {
	const along = dark === null ? 0 : dark ? -ALONG : ALONG;
	return { ...mood, brightness: own.brightness + along };
}

/** How colourful something dark may be that takes its hue from a colour with this chroma. A dark colour needs more of it than a pale one to look like the same colour. A grey stays grey. */
export function accentChroma(chroma: number): number {
	return Math.min(0.15, 0.07 + chroma * 0.6) * Math.min(1, chroma / VIVID);
}

/**
 * Text, accent and glass in the colours of the picture, or of the tint that was
 * chosen for the page. The hue comes from there, the lightness from what text
 * needs, and the chroma is held so low that text still looks like text.
 */
export function inksFor(mood: Mood, tint: Rgb | null, dark: boolean): Inks {
	const { h, c } = tint ? rgbToOklch(tint) : mood.striking;
	// Never that of a tint: a shadow in a colour that the picture does not have shows as a line around every letter.
	const glass = mood.overall;
	// A grey has no hue to pass on.
	const vivid = Math.min(1, c / VIVID);
	return dark
		? {
				dark,
				text: oklchToRgb({ l: 0.965, c: 0.018 * vivid, h }),
				accent: oklchToRgb({ l: 0.89, c: Math.min(0.095, 0.05 + c * 0.4) * vivid, h }),
				firm: oklchToRgb({ l: 0.965, c: 0.04 * vivid, h }),
				paper: oklchToRgb({ l: 0.26, c: Math.min(0.085, glass.c * 1.3), h: glass.h }),
			}
		: {
				dark,
				text: oklchToRgb({ l: 0.21, c: 0.03 * vivid, h }),
				accent: oklchToRgb({ l: 0.43, c: accentChroma(c), h }),
				firm: oklchToRgb({ l: 0.24, c: 0.09 * vivid, h }),
				paper: oklchToRgb({ l: 0.975, c: Math.min(0.012, glass.c * 0.3), h: glass.h }),
			};
}
