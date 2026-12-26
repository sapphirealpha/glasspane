import { BLACK, WHITE, contrast, contrastAgainst, linear, luminance, mix, oklchToRgb, rgbToHex, rgbToOklch, type Rgb } from '../style/color';
import type { Box, Size } from './framing';
import { LIGHT, bendTable, edgeAt, glint, smoothstep, type LensShape } from './lens';
import { accentChroma, inksFor, moodOf, moodWithin, takesLightText, type Lead, type Mood } from './palette';

/**
 * Draws a wallpaper with glass panels lying on it into one canvas. Nothing here
 * is live: the result is a still picture that the page scrolls over, so blur and
 * refraction cost nothing after the bake.
 */

export interface GlassPanel extends LensShape {
	/** Width of the bent edge, px. */
	bezel: number;
	/** Thickness of the glass, px. A thicker panel bends the picture further. */
	thickness: number;
	/** How much larger the picture looks through the panel, as it does under a slab of glass. 1 leaves it alone. */
	zoom: number;
	/** A small panel around a title or buttons. It picks the ink that suits what lies behind it. */
	capsule: boolean;
}

/** Share of the picture that a shadow hides right beside a letter: with its first eight layers at full strength, and with all sixteen. */
export type LayerCover = readonly [number, number];

export interface GlassFinish {
	/** Blur behind the flat part, px. */
	blur: number;
	/** Strength of the veil that keeps text readable, 0 to 1. */
	veil: number;
	/** Null picks a colour from the picture, so that the glass takes on its surroundings. Any other gets darker or lighter as far as text needs it. */
	tint: Rgb | null;
	/** 0 to 1. */
	highlight: number;
	/** 0 to 1. */
	shadow: number;
	/** How far the picture lies behind the glass, 0 to 1. */
	depth: number;
	/** What the shadow of the text hides, beside small text and beside the thick strokes of a heading. Null when text has no shadow. */
	halo: { readonly text: LayerCover; readonly heading: LayerCover } | null;
	/** The colours of the text and of the glass come from the wallpaper or the tint, and so does the choice between light and dark text. Otherwise the theme has the say. */
	adapt: boolean;
	/** Colours that the user has chosen for the text, and for headings and links. */
	own?: OwnColors;
	/** The theme has light text on a dark background. */
	dark: boolean;
	/** Text on the glass must reach `ratio`. */
	text: Rgb;
	background: Rgb;
	ratio: number;
	/** What icons and checkboxes must reach. They have no shadow of their own, so with `halo` this is a limit of its own. */
	marks: number;
	/**
	 * Share of the picture on which all of this may be a third less. The shadow is
	 * the same for the whole page, so without that the sun on a wallpaper, or a lamp,
	 * gives every word on it an outline that only a few of them need.
	 */
	spared: number;
}

export interface OwnColors {
	readonly text: Rgb | null;
	readonly accent: Rgb | null;
	/** They are used as they were chosen, and an outline makes them read. Otherwise they keep their hue, and get lighter or darker as far as they have to. */
	readonly exact: boolean;
}

export interface BakeJob {
	/** The wallpaper in canvas pixels, already cropped to the page. */
	picture: HTMLCanvasElement;
	/** Canvas pixels per CSS pixel. All sizes in panels and finish are CSS pixels. */
	density: number;
	panels: readonly GlassPanel[];
	finish: GlassFinish;
	/** A draft that is replaced within a moment. It may save time where that costs sharpness. */
	rough: boolean;
	/** What an earlier drawing of the same picture has found out about it. A draft looks at a quarter of the pixels, and must not come to another choice of colours. */
	mood?: Mood | null;
	/** The same for the colours of the user's own. Close to the limit, the outline around them would go back and forth between dark and pale while a slider moves. */
	sides?: OwnSides | null;
	/** Which of those colours the last finished drawing had to change. Another one does so again for less, or a sidebar that opens could change the shade of all text. */
	wasFitted?: OwnSides['fitted'] | null;
	/** Panels on the rest of the same wallpaper, of which only the shadow can reach into this part of it. */
	beside?: readonly GlassPanel[];
	/** For a part of a window. */
	lead?: Lead | null;
	/** It floats over other things. Only the glass is wanted, and its shadow, and all around it stays clear. */
	isLoose?: boolean;
	/** What the last drawing of the same look came to. While only the size of something is dragged, there is no need to ask again, and the colours stay what they are. */
	dress?: Dress | null;
	/** The colours of the page that these capsules belong to. Their picture is the strip above that page, and their shadows are gone where the page begins. */
	under?: Dress | null;
	/** What earlier drawings of the same piece of picture, blurred the same way, have seen behind a panel. Most sliders have no say in that, and to look again takes a third of a drawing. */
	seen?: Map<string, Behind>;
}

/** All that a drawing has to find out about its picture before it can begin. */
export interface Dress extends Pick<PageDress, 'finish' | 'needs' | 'page'> {
	/** The same without the colours that the user has chosen, which capsules go by. */
	usual: Pick<PageDress, 'needs' | 'page'>;
	deep: boolean;
	mood: Mood | null;
	sides: OwnSides | null;
	/** One for every capsule. */
	inks: readonly CapsuleVeil[];
	/** The same without the colour that the user has chosen, or null where they do not have it. */
	plain: readonly CapsuleVeil[] | null;
}

/** Whether the user's own colours count as light, with a dark shadow around them. */
export interface OwnSides {
	text: boolean;
	accent: boolean;
	/** Whether the glass was deep. With a tint it can turn while its veil gets stronger, and then the colours have to choose anew. */
	glass: boolean;
	/** Which of them had to get lighter or darker to be read. */
	fitted: Readonly<Record<keyof Legible, boolean>>;
}

export interface CapsuleInk {
	/** The capsule shows another ink than the text of the page, because that suits the picture behind it better. */
	turned: boolean;
	/** The colour of its title and its icons. */
	ink: Rgb;
	/** Colour of the shadow of its title. */
	color: Rgb;
	/** How strong the shadow of its title has to be, 0 to 1. */
	halo: number;
}

export interface BakeResult {
	/** The veil of the page in use, which can be stronger than the one asked for. */
	veil: number;
	/** Colour of the shadow of the text and of the plates behind icons. It is that of the glass, unless that has a tint. */
	color: Rgb;
	/** How strong the shadow of the text has to be on this picture: up to 1 for its first eight layers, up to 2 with the second eight. */
	halo: number;
	/** The same for headings, which need less of it. */
	haloLarge: number;
	/** Share of the veil's colour that icons and checkboxes need behind them, 0 to 1. */
	plate: number;
	/** The text is light. */
	dark: boolean;
	/** The glass shows more of the dark end of the scale. With a colour of the user's own the text can be on the other side. */
	deep: boolean;
	text: Rgb;
	/** For the title and the first two levels of headings. */
	heading: Rgb;
	/** For links and small headings, which have to read nearly as well as text does. */
	link: Rgb;
	/** Colour of the shadow of headings and links. It is that of the text, unless they have a colour of the user's own that needs the other one. */
	accentShade: Rgb;
	/** How strong the shadow of links has to be. */
	haloLink: number;
	/** What of the user's own colours reads on this picture. */
	legible: Legible;
	/** Null where the theme has the say. */
	mood: Mood | null;
	/** Null where the user has not chosen a colour. */
	sides: OwnSides | null;
	/** One for every capsule, in the order of the panels. */
	capsules: CapsuleInk[];
	/** The same without the colour that the user has chosen, for when others beside them cannot have it. Null where these do not have it either. The glass of both is the same. */
	plain: CapsuleInk[] | null;
	/** For the next one. */
	dress: Dress;
}

/**
 * The wallpaper is judged by averages of squares this wide, CSS px. A bright line
 * as thin as two strokes of a letter shows in them at most of its strength, a
 * single star does not.
 */
const PROBE_CELL = 2;
/** The relief may cost this much veil before it gives way. */
const RELIEF_COST = 0.03;
const BEND_STEPS = 256;
/** Red bends less and blue more, which gives the edge its faint colour fringe. */
const DISPERSION = [0.982, 1, 1.018] as const;
/** Below this shift, px, the fringe is thinner than a pixel. */
const FRINGE_FROM = 6;
/** How far the thin dark line reaches outside the glass, px. */
export const OUTER_REACH = 2;
/** From this blur on, px, the middle is so soft that the bent edge may fade into it. Below, the edge has to meet it line for line, the more the sharper it is. Not in canvas pixels: a draft has to take the same path as the picture that follows it. */
const SOFT_FROM = 4;
/** Strongest reflection on the face of the glass, as a share of white. */
const SHEEN = 0.03;
/** How far the reflection reaches from the near corner, as a share of the diagonal. Wider than this it only turns dark parts of the picture grey. */
const SHEEN_REACH = 0.3;
/** Panels smaller than this, px, are thinner glass and get less relief. */
const RELIEF_FULL = 240;
/**
 * Blur and offset of the shadow under the near edge, and of the light at the far
 * edge, as multiples of the reach of the relief. Both keep close to the edge: a
 * narrow line there reads as the thickness of the glass, a wide soft one as dirt
 * on it.
 */
const SHADE_BLUR = 0.8;
const SHADE_OFFSET = 0.45;
const GLOW_BLUR = 0.7;
const GLOW_OFFSET = 0.3;
/** Text keeps at least this far from the edge of its panel, px. Closer than that it fades out or belongs to the rim. */
const TEXT_INSET = 10;
/** The relief has no fine detail, so it is drawn at half the size and stretched. Its shadows cost a quarter that way. */
const RELIEF_SCALE = 0.5;
/** How much of its blur a shadow can be seen across. */
const SEEN_BLUR = 0.8;
/** Pixels per CSS pixel where shadows are drawn by themselves. */
const SHADOW_SCALE = 0.35;
/** How far inside a note a pixel of that sheet lies that shows nowhere beside the note, in its own pixels (`paintInNote`). */
const WELL_WITHIN = 1.5;
/** Strength of the shadow of the text, in twentieths of one set of layers. Below the first it would not show as a shadow at all. */
const HALO_STEPS = 20;
const SOFTEST_HALO = 4;
const STRONGEST_HALO = HALO_STEPS * 2;
/** Large bold text reads at two thirds of the contrast that small text needs, but never below this. */
const LARGE_RATIO = 3;
/** Where text may fall short on a small part of the picture, it still has to reach this much of its target there. */
const EASED = 2 / 3;
/** How much a shadow differs from the picture on the whole, in lightness from 0 to 1. Up to the first it is hardly seen, and nothing is gained by making it weaker still. From the second on every bit of it counts. */
const HARDLY_SEEN = [0.04, 0.06] as const;
/** Headings take their colour at this share of the shadow that the text has, where one will do there. Otherwise the accent would use up all of it and leave them the same heavy outline. */
const HEADING_HALO = 0.9;
/** Links get along with a little less than the text around them. Held to all of it they would have hardly any colour of their own. */
const LINK_SHARE = 0.8;
/** The other ink has to save this much veil before a capsule turns of its own accord, or the text of a page with a tint. A capsule beside one that has turned follows for less. */
const TURN_GAIN = 0.15;
/** Shades of a tint that are told apart on its way to black or white. */
const TINT_STEPS = 32;
/** A colour of the user's own can be one that hardly reads on anything. It asks for no more than this part of the contrast that it has on the colour of its shadow, or the shadow would have to hide the picture completely. */
const OWN_PART = 0.75;
/** What WCAG asks of small text. A guard that asks for more is the strict one. */
const USUAL_RATIO = 4.5;
/** How far in lightness, from 0 to 1, a colour of the user's own has to be from the shadow of the glass to stay as it is, and how far it goes when it has to change. Just far enough would look dull, and need a heavy shadow. */
const OWN_DISTANCE = { least: 0.36, goal: 0.47 } as const;
/** How much a shadow at its strongest may differ from the picture, as in `HARDLY_SEEN`, so that such a colour can count on it: one that has been left as it is, and one that had to change the last time. */
const OWN_HIDDEN = { first: 0.07, again: 0.055 } as const;
/** With this much contrast it keeps the shadow that goes with the glass, also where the other one would give it more. A little more than large text needs, because some of the picture shows through the strongest shadow. */
const OWN_SIDE = 3.3;
/** On glass without a shadow of the text the veil alone carries the text, and a tint may take this much more of it than the picture's own colour needs. With any less, hardly a hint of the tint would be left. */
const TINT_ROOM = 0.1;
/** The same for the shadow: a tint may make it this much stronger, but not call for its second eight layers. */
const TINT_HALO = 0.15;

/** Blur washes colours out, so a blurred picture is made more vivid to match. A sharp one is left exactly as it is. */
function vividFor(blur: number): number {
	return 1 + 0.45 * smoothstep(0, 5, blur);
}

/** A canvas in main memory: reading it back is instant, and it does not wake the graphics card. */
export function sheet(width: number, height: number): CanvasRenderingContext2D {
	const canvas = createEl('canvas', { attr: { width: String(Math.max(1, Math.round(width))), height: String(Math.max(1, Math.round(height))) } });
	const paint = canvas.getContext('2d', { willReadFrequently: true });
	if (!paint) throw new Error('A canvas is not available');
	return paint;
}

/** A strong blur can work on a small copy, because it removes the detail that the missing pixels would hold. */
function softScale(blur: number): number {
	if (blur < 3) return 1;
	return blur < 8 ? 0.5 : 0.25;
}

/** A blurred copy whose edges stay as bright as the picture, instead of fading out. */
export function soften(source: HTMLCanvasElement, blur: number, vivid: number): CanvasRenderingContext2D {
	const scale = softScale(blur);
	const width = Math.max(1, Math.round(source.width * scale));
	const height = Math.max(1, Math.round(source.height * scale));
	const radius = blur * scale;
	if (radius === 0 && vivid === 1) {
		const copy = sheet(width, height);
		copy.drawImage(source, 0, 0);
		return copy;
	}
	const margin = Math.ceil(radius * 3) + 1;
	const padded = sheet(width + margin * 2, height + margin * 2);
	padded.imageSmoothingQuality = 'high';
	padded.drawImage(source, margin, margin, width, height);
	const { canvas } = padded;
	padded.drawImage(canvas, margin, margin, width, 1, margin, 0, width, margin);
	padded.drawImage(canvas, margin, margin + height - 1, width, 1, margin, margin + height, width, margin);
	padded.drawImage(canvas, margin, 0, 1, canvas.height, 0, 0, margin, canvas.height);
	padded.drawImage(canvas, margin + width - 1, 0, 1, canvas.height, margin + width, 0, margin, canvas.height);
	const result = sheet(width, height);
	// A filter that changes nothing still costs a pass over every pixel.
	if (radius > 0 || vivid !== 1) result.filter = `blur(${radius}px) saturate(${vivid})`;
	result.drawImage(canvas, -margin, -margin);
	return result;
}

/** A picture as the flat part of frosted glass shows it. */
export function frosted(picture: HTMLCanvasElement, density: number, blur: number): HTMLCanvasElement {
	return soften(picture, blur * density, vividFor(blur)).canvas;
}

/** The picture's own colour, brought to the brightness of the theme's background. */
function matchedVeil(average: Rgb, background: Rgb, dark: boolean): Rgb {
	if (!dark) return mix(average, WHITE, 0.12);
	const factor = Math.min(1, Math.sqrt(luminance(background) / Math.max(luminance(average), 1e-3)) * 0.9);
	const darkened = mix(average, BLACK, factor);
	// A bright picture has to be darkened so far that its colour turns muddy, so less of it stays.
	const tinted = mix(darkened, background, 0.3 + 0.35 * Math.min(1, factor * 1.6));
	// Darker than the theme's background, because a dark veil can be thinner for the same contrast.
	return mix(tinted, BLACK, 0.5);
}

export interface Veil {
	color: Rgb;
	/** 0 to 1. Can be stronger than the one asked for. */
	strength: number;
	/** How strong the shadow of the text is, 0 to 2. */
	halo: number;
	/** How strong the shadow of a heading is, 0 to 2. */
	large: number;
	/** How strong the plate has to be that marks without a shadow need behind them, 0 to 1. */
	plate: number;
	/** Share of the relief that may stay, 0 to 1. Below 1 where text would not read with the whole of it on any veil, and where that would cost more than `RELIEF_COST`. */
	relief: number;
}

/** False where a colour of the user's own does not read well, whatever the shadow does. */
export interface Legible {
	text: boolean;
	accent: boolean;
}

export interface PageVeil extends Veil {
	/**
	 * The colour in which the veil can be thinnest, which comes from the picture. It
	 * is that of the veil unless a tint takes its place, and always that of the
	 * shadow of the text: a shadow in any other would show on the glass as a glow.
	 */
	natural: Rgb;
	/** The accent, or as much of it as headings can do with. */
	heading: Rgb;
	/** The same for links. */
	link: Rgb;
	/** Colour of the shadow of both. */
	accentShade: Rgb;
	/** How strong the shadow of links is, 0 to 2. */
	linkHalo: number;
	legible: Legible;
}

export interface CapsuleVeil extends Veil {
	/** The ink is not that of the page: it is the one for the other side of the text, or the theme's background colour where the theme has the say. */
	turned: boolean;
	ink: Rgb;
	/** As for the page. */
	natural: Rgb;
}

/** Shadows and reflections that give a panel its thickness, as opacities. */
export interface Relief {
	/** The shadow that the near edge throws onto the picture below. */
	shade: number;
	/** The light that the far edge gathers. */
	glow: number;
	/** The reflection on the face. */
	sheen: number;
}

export function reliefFor({ depth, shadow, highlight, dark }: Pick<GlassFinish, 'depth' | 'shadow' | 'highlight' | 'dark'>, share = 1): Relief {
	// Fades in over the first quarter of the slider, so that a little depth is a little relief.
	const present = Math.min(1, depth * 4) * share;
	return {
		shade: shadow * (0.14 + 0.3 * depth) * present,
		glow: highlight * depth * (dark ? 0.22 : 0.14) * share,
		// A white reflection on light glass would not show, and it would only cost contrast.
		sheen: dark ? SHEEN * highlight * (0.4 + 0.6 * depth) * present : 0,
	};
}

/** How far the relief reaches into a panel of full size, px. */
function reliefReach(depth: number): number {
	return 3 + 9 * depth;
}

/** Share of a soft edge that is left `distance` further on, where its blur has the given width. Close to the normal curve. */
function tail(distance: number, blur: number): number {
	return 1 / (1 + Math.exp((1.702 * distance) / (blur / 2)));
}

/** What of the relief can lie under text, as `VeilNeeds` wants it. Only what costs contrast counts: white under light text, black under dark text. */
export function underText(relief: Relief, { depth, dark }: Pick<GlassFinish, 'depth' | 'dark'>): Pick<VeilNeeds, 'lift' | 'dim'> {
	const reach = reliefReach(depth);
	const shade = relief.shade * tail(TEXT_INSET + LIGHT.y * SHADE_OFFSET * reach, SHADE_BLUR * reach);
	const glow = relief.glow * tail(TEXT_INSET + LIGHT.y * GLOW_OFFSET * reach, GLOW_BLUR * reach);
	// The reflection lies at the near corner and the gathered light at the far edge, so text has at most one of them behind it.
	return dark ? { lift: Math.max(relief.sheen, glow), dim: 0 } : { lift: 0, dim: shade };
}

export interface VeilNeeds extends Pick<GlassFinish, 'veil' | 'tint' | 'halo' | 'dark' | 'text' | 'background' | 'ratio' | 'marks'> {
	/** The most that the relief of the glass can add under text: a share of white, and a share of black. */
	lift: number;
	dim: number;
	/** The colour that headings and links would like to have, and the same as dark or as light as the text, for where it does not read. Without one they have that of the text. */
	accent?: { wanted: Rgb; firm: Rgb };
	/** The colour of the glass, where it is settled already. Without one it is worked out from the picture. */
	paper?: Rgb;
	/** The other ink for capsules, and the glass that goes with it. Without one it is the theme read the other way round. */
	other?: { text: Rgb; paper: Rgb };
	/** The text has a colour of the user's own. Then this is the glass, whatever the text needs. */
	glass?: Pick<Veil, 'color' | 'strength' | 'relief'>;
	/** A colour of the user's own for headings and links, and that of its shadow. */
	ownAccent?: { color: Rgb; shade: Rgb };
	/** Nothing unless said. */
	spared?: number;
	/** What is left of a target there. */
	eased?: number;
}

/** What lies on the veil where text stands. */
export interface OnVeil extends Pick<VeilNeeds, 'lift' | 'dim'> {
	/** Share that the shadow of the text hides. */
	cover: number;
	/** Colour of that shadow. */
	shade: Rgb;
}

/** How well a text reads on something of this luminance. */
type Reading = (light: number) => number;

/**
 * The luminance of what text has behind it, for one veil and any colour of the
 * picture: the veil, what of the relief lies on the glass there, and the shadow
 * of the text itself. These layers all blend in a straight line, so together
 * they are one factor and one sum a channel. A drawing asks this so often that
 * going through the layers one by one takes most of the time. The tests do that,
 * to compare (`behindText`).
 */
export function lightBehindText(veil: Rgb, strength: number, { lift, dim, cover, shade }: OnVeil, relief = 1): (picture: Rgb) => number {
	const [lifted, dimmed] = [lift * relief, dim * relief];
	const kept = (1 - cover) * (1 - lifted) * (1 - dimmed);
	const added = (channel: keyof Rgb): number => shade[channel] * cover + 255 * lifted * (1 - cover) + veil[channel] * strength * kept;
	const [red, green, blue] = [added('r'), added('g'), added('b')];
	const share = kept * (1 - strength);
	return ({ r, g, b }) => 0.2126 * linear(red + r * share) + 0.7152 * linear(green + g * share) + 0.0722 * linear(blue + b * share);
}

/** Share of the picture that a shadow of the given strength hides. Both sets of layers add up in a straight line, one after the other. */
export function haloCover(layers: LayerCover | undefined, strength: number): number {
	if (!layers) return 0;
	const [once, twice] = layers;
	return strength <= 1 ? once * strength : once + (twice - once) * Math.min(1, strength - 1);
}

/** What lies behind a panel, as far as the veil on it is concerned. */
export interface Behind {
	/** The colours that a check has to ask about: two for each step that occurs, its darker and its lighter end. */
	colors: Rgb[];
	/** How much of the picture each of these steps has. */
	shares: number[];
	average: Rgb;
}

/**
 * Looks at the picture behind these boxes, all of them in its own pixels. A
 * sample is the average of a square of `cell` pixels, and there is one for every
 * place that the square fits into, so that a bright line of that width counts
 * wherever it lies. The square need not be a whole number of pixels wide: its last
 * row and column then count by the part of them that it covers.
 *
 * Colours are gathered in 32 steps a channel. Of each step that occurs both ends
 * are kept, the darkest and the lightest colour it can hold. What lies behind text
 * gets lighter with every channel of the picture, so whatever colour of a step a
 * sample has, one of the two ends reads no better.
 */
export function coloursBehind({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>, boxes: readonly Box[], cell: number): Behind {
	const colors: Rgb[] = [];
	const steps: number[] = [];
	const times = new Uint32Array(32 ** 3);
	// The sums for the average have places in an array, which are written to as they are. As variables that `add`
	// shares with the rest, each would be a new number in memory with every sample, and so would an array for the steps.
	const sums = new Float64Array(3);
	let count = 0;
	const add = (r: number, g: number, b: number): void => {
		sums[0] = (sums[0] ?? 0) + r;
		sums[1] = (sums[1] ?? 0) + g;
		sums[2] = (sums[2] ?? 0) + b;
		count += 1;
		const stepR = (r + 0.5) >> 3;
		const stepG = (g + 0.5) >> 3;
		const stepB = (b + 0.5) >> 3;
		const step = (stepR << 10) | (stepG << 5) | stepB;
		const before = times[step] ?? 0;
		times[step] = before + 1;
		if (before > 0) return;
		steps.push(step);
		colors.push({ r: stepR * 8, g: stepG * 8, b: stepB * 8 }, { r: stepR * 8 + 7, g: stepG * 8 + 7, b: stepB * 8 + 7 });
	};
	// Weights are whole numbers of sixteenths, so the running sums below stay free of rounding errors.
	const side = Math.max(16, Math.round(cell * 16));
	for (const box of boxes) {
		// Never less than a pixel, so that a panel beside the picture is judged by the part of it that is nearest.
		const left = Math.min(width - 1, Math.max(0, Math.floor(box.x)));
		const top = Math.min(height - 1, Math.max(0, Math.floor(box.y)));
		const across = Math.max(1, Math.min(width, Math.ceil(box.x + box.width)) - left);
		const down = Math.max(1, Math.min(height, Math.ceil(box.y + box.height)) - top);
		if (side === 16) {
			// A square of one pixel is that pixel.
			for (let y = top; y < top + down; y++) {
				const end = (y * width + left + across) * 4;
				for (let at = (y * width + left) * 4; at < end; at += 4) add(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0);
			}
			continue;
		}
		const [wide, high] = [Math.min(side, across * 16), Math.min(side, down * 16)];
		// How many columns and rows the square covers whole, and how much of the next one.
		const [columnsWhole, columnPart] = [wide >> 4, wide & 15];
		const [rowsWhole, rowPart] = [high >> 4, high & 15];
		const share = 1 / (wide * high);
		// One sum for each column, over as many rows as the square is high. From one place to the next only what
		// comes in is added and what goes out is taken off, so a large square costs no more than a small one.
		const columns = new Int32Array(across * 4);
		for (let y = 0; y < down; y++) {
			const comes = ((top + y) * width + left) * 4;
			// A row leaves in two steps: first all but the part that the edge of the square still covers, then that part.
			// Until there is such a row, any other stands in for it with a weight of nothing.
			const [fades, mostOfIt] = y >= rowsWhole ? [comes - rowsWhole * width * 4, 16 - rowPart] : [comes, 0];
			const [goes, restOfIt] = y > rowsWhole ? [fades - width * 4, rowPart] : [comes, 0];
			for (let at = 0; at < columns.length; at++) {
				columns[at] = (columns[at] ?? 0) + (data[comes + at] ?? 0) * 16 - (data[fades + at] ?? 0) * mostOfIt - (data[goes + at] ?? 0) * restOfIt;
			}
			if (y * 16 + 16 < high) continue;
			let [r, g, b] = [0, 0, 0];
			for (let x = 0; x < across; x++) {
				const at = x * 4;
				r += (columns[at] ?? 0) * 16;
				g += (columns[at + 1] ?? 0) * 16;
				b += (columns[at + 2] ?? 0) * 16;
				if (x >= columnsWhole) {
					const gone = at - columnsWhole * 4;
					r -= (columns[gone] ?? 0) * (16 - columnPart);
					g -= (columns[gone + 1] ?? 0) * (16 - columnPart);
					b -= (columns[gone + 2] ?? 0) * (16 - columnPart);
				}
				if (x > columnsWhole && columnPart > 0) {
					const gone = at - (columnsWhole + 1) * 4;
					r -= (columns[gone] ?? 0) * columnPart;
					g -= (columns[gone + 1] ?? 0) * columnPart;
					b -= (columns[gone + 2] ?? 0) * columnPart;
				}
				if (x * 16 + 16 >= wide) add(r * share, g * share, b * share);
			}
		}
	}
	return { colors, shares: steps.map((step) => (times[step] ?? 0) / count), average: count === 0 ? BLACK : { r: (sums[0] ?? 0) / count, g: (sums[1] ?? 0) / count, b: (sums[2] ?? 0) / count } };
}

/**
 * Asks how well something reads on every colour of the picture. Nowhere may it
 * fall below the target, or, where a share of the picture is spared, not below
 * the `eased` part of it and not on more than that share.
 */
function asker({ colors, shares }: Behind, spared = 0, eased = EASED): (reads: (picture: Rgb) => number, target: number) => boolean {
	// Those that fell short last time are asked first, since they are likely to fall short again.
	let suspects: number[] = [];
	return (reads, target) => {
		const floor = spared > 0 ? target * eased : target;
		const short: number[] = [];
		let area = 0;
		const passes = (step: number): boolean => {
			const [darker, lighter] = [colors[step * 2], colors[step * 2 + 1]];
			const reached = darker && lighter ? Math.min(reads(darker), reads(lighter)) : target;
			if (reached >= target) return true;
			short.push(step);
			area += shares[step] ?? 0;
			return reached >= floor && area <= spared;
		};
		const known = new Set(suspects);
		const holds = suspects.every(passes) && shares.every((_, step) => known.has(step) || passes(step));
		if (!holds) suspects = short;
		return holds;
	};
}

/** The weakest veil from `from` upwards that passes, in whole percent. The search goes upwards because contrast can dip on the way to a coloured veil. */
function weakest(from: number, passes: (strength: number) => boolean): number {
	let percent = from * 100;
	while (percent < 100 && !passes(percent / 100)) percent = Math.min(100, Math.floor(percent + 1));
	return percent / 100;
}

/** The weakest shadow of the text that passes, or the strongest there is. None on glass without one. */
function weakestHalo(shadowed: boolean, passes: (halo: number) => boolean): number {
	let step = shadowed ? SOFTEST_HALO : 0;
	while (shadowed && step < STRONGEST_HALO && !passes(step / HALO_STEPS)) step += 1;
	return step / HALO_STEPS;
}

/**
 * Colour and strength of the veil that keeps text readable in front of what lies
 * behind it, and how strong the shadow of the text has to be. The picture itself
 * is never changed. The shadow comes first, because it only touches what lies
 * right beside a letter; the veil rises where even the full shadow is not enough.
 */
export function veilFor(behind: Behind, needs: VeilNeeds): PageVeil {
	const sparing = tintedVeil(behind, needs);
	// Without a guard the shadow is as strong as it is. To spare nothing makes it stronger, never weaker, so one that shows already is settled.
	if (!needs.spared || !needs.halo || needs.ratio === 0 || prominence(behind, sparing, needs) >= HARDLY_SEEN[1]) return sparing;
	// On the same glass. A tint would give way again for the sake of that small part, and the whole page would change its colour.
	const again = (change: Pick<VeilNeeds, 'spared' | 'eased'>): PageVeil => settle(behind, { ...needs, ...change }, sparing.color, sparing.natural);
	const strict = again({ spared: 0 });
	if (strict.strength > sparing.strength) return sparing;
	// Behind a night sky the shadow is as good as invisible, so there text can just as well read on the moon too.
	// The way from one to the other is a gradual one, or the shadow would jump while a slider moves.
	const seen = smoothstep(...HARDLY_SEEN, prominence(behind, strict, needs));
	const page = seen === 0 ? strict : seen === 1 ? sparing : again({ spared: needs.spared, eased: 1 - (1 - EASED) * seen });
	// Links in a colour of the user's own can need more of it than the text, and then theirs may show where that of the text does not.
	const { ownAccent } = needs;
	if (!ownAccent || remoteness(behind, strict, ownAccent.shade) * haloCover(needs.halo.text, strict.linkHalo) < HARDLY_SEEN[1]) return page;
	return { ...page, large: sparing.large, linkHalo: sparing.linkHalo, legible: { ...page.legible, accent: sparing.legible.accent } };
}

/** How much the shadow of the text differs from what lies around it, on the whole of the page. */
function prominence(behind: Behind, page: PageVeil, needs: VeilNeeds): number {
	return remoteness(behind, page, page.natural) * haloCover(needs.halo?.text, page.halo);
}

/** How far a colour is in lightness, from 0 to 1, from what the glass shows, on the whole of the page. */
function remoteness({ colors, shares }: Behind, { color, strength }: Pick<Veil, 'color' | 'strength'>, shade: Rgb): number {
	const lightness = (shown: Rgb): number => Math.cbrt(luminance(shown));
	const own = lightness(shade);
	return shares.reduce((sum, share, step) => {
		const picture = colors[step * 2];
		return picture ? sum + share * Math.abs(lightness(mix(color, picture, strength)) - own) : sum;
	}, 0);
}

/** The veil in the colour of the picture, or in a tint as far as text can do with it. */
function tintedVeil(behind: Behind, needs: VeilNeeds): PageVeil {
	const { tint, text, dark, lift, dim, halo } = needs;
	const natural = needs.paper ?? suitedColor(behind.average, needs);
	if (needs.glass) return settle(behind, needs, needs.glass.color, natural);
	if (!tint) return settle(behind, needs, natural, natural);
	// A colour that was asked for gives way before the glass does. As it is, many would leave text so little contrast
	// that only a solid veil could carry it. So it gets darker under light text and lighter under dark text, until the
	// veil can be about as thin as in the picture's own colour, and the shadow about as weak.
	const least = settle(behind, { ...needs, veil: roomFrom(needs) }, natural, natural);
	const strength = tintLimit(needs, least.strength);
	const everywhere = asker(behind, needs.spared, needs.eased);
	const reads = contrastAgainst(text);
	const reading = Math.min(needs.ratio, contrast(text, natural)) - 1e-9;
	const cover = haloCover(halo?.text, Math.max(least.halo, Math.min(1, least.halo + TINT_HALO)));
	const passes = (color: Rgb): boolean => {
		const light = lightBehindText(color, strength, { lift, dim, cover, shade: natural }, least.relief);
		return everywhere((picture) => reads(light(picture)), reading);
	};
	return settle(behind, needs, closestTint(tint, dark ? BLACK : WHITE, passes), natural);
}

/** The same for a veil of a given colour. */
function settle(behind: Behind, needs: VeilNeeds, color: Rgb, natural: Rgb): PageVeil {
	const shadowed = needs.halo !== null;
	const { wanted, firm } = needs.accent ?? { wanted: needs.text, firm: needs.text };
	const { ownAccent, glass, lift, dim } = needs;
	const accentShade = ownAccent?.shade ?? natural;
	// Every colour counts, not only the darkest and the lightest: mixed with a coloured veil, one in between can come out worse.
	const everywhere = asker(behind, needs.spared, needs.eased);
	/** Whether an ink reaches the target in front of all of the picture. */
	const carried = (against: (light: number) => number, strength: number, cover: number, target: number, relief: number, shade = natural): boolean => {
		const light = lightBehindText(color, strength, { lift, dim, cover, shade }, relief);
		return everywhere((picture) => against(light(picture)), target);
	};
	/** Whether a colour of the user's own reads at least as well as large text has to. */
	const legibleIn = (ink: Rgb, shade: Rgb, { strength, relief }: Pick<Veil, 'strength' | 'relief'>, halo: number): boolean =>
		carried(contrastAgainst(ink), strength, haloCover(needs.halo?.text, halo), Math.min(needs.ratio || LARGE_RATIO, LARGE_RATIO), relief, shade);
	if (needs.ratio === 0) {
		const [usual, accent] = [shadowed ? 1 : 0, ownAccent?.color ?? wanted];
		const veil = { strength: glass?.strength ?? needs.veil, relief: glass?.relief ?? 1 };
		const legible = { text: !glass || legibleIn(needs.text, natural, veil, usual), accent: !ownAccent || legibleIn(accent, accentShade, veil, usual) };
		return { ...veil, color, halo: usual, large: usual, plate: 0, natural, heading: accent, link: accent, accentShade, linkHalo: usual, legible };
	}
	// Whatever was asked for, a theme cannot have more than it has on this colour.
	const most = glass ? ownTarget(contrast(needs.text, natural), needs.ratio) : contrast(needs.text, natural);
	const [reading, marks] = [Math.min(needs.ratio, most) - 1e-9, Math.min(needs.marks, most) - 1e-9];
	const text = contrastAgainst(needs.text);
	const least = glass?.strength ?? needs.veil;
	/** The shadow comes first and the veil second, for a given share of the relief. */
	const solve = (share: number): Pick<Veil, 'halo' | 'strength'> & { stands: boolean } => {
		const reads = (strength: number, halo: number): boolean => carried(text, strength, haloCover(needs.halo?.text, halo), reading, share);
		const halo = weakestHalo(shadowed, (trial) => reads(least, trial));
		if (glass) return { halo, strength: least, stands: true };
		const strength = weakest(least, (trial) => reads(trial, halo));
		// The search ends at the solid veil whether text reads there or not.
		return { halo, strength, stands: strength < 1 || reads(1, halo) };
	};
	// The relief is decoration. It gives way where text would not read with it even on the solid veil, and where keeping
	// it would cost the picture more than a few points of veil.
	let tenths = glass ? glass.relief * 10 : 10;
	let solved = solve(tenths / 10);
	if (!glass && (solved.strength > needs.veil || !solved.stands)) {
		const allowed = solve(0).strength + RELIEF_COST;
		while (tenths > 0 && (!solved.stands || solved.strength > allowed)) {
			tenths -= 1;
			solved = solve(tenths / 10);
		}
	}
	const relief = tenths / 10;
	const { halo, strength } = solved;
	// Marks have no shadow. Without one for the text they are safe already, because they never need more than text does.
	let plate = 0;
	while (shadowed && plate < HALO_STEPS && !carried(text, strength, plate / HALO_STEPS, marks, relief)) plate += 1;
	// The accent gets as dark or as light as the text as far as it has to. Whatever carries the text carries that too.
	const inked = (shade: Rgb, cover: number, target: number): boolean => carried(contrastAgainst(shade), strength, cover, target, relief);
	const accented = (cover: number, goal: number): Rgb => {
		const passes = (shade: Rgb): boolean => inked(shade, cover, goal);
		return passes(firm) ? closestTint(wanted, firm, passes) : closestTint(firm, needs.text, passes);
	};
	const legible = { text: !glass || legibleIn(needs.text, natural, { strength, relief }, halo), accent: true };
	const [small, big] = [Math.min(needs.ratio, Math.max(LARGE_RATIO, needs.ratio * LINK_SHARE)), Math.min(needs.ratio, Math.max(LARGE_RATIO, needs.ratio / 1.5))];
	if (ownAccent) {
		// As it is, with as much shadow as it takes. The first two levels of headings and the links are asked one by one.
		const { color: accent, shade } = ownAccent;
		const against = contrastAgainst(accent);
		const shadowFor = (layers: LayerCover | undefined, goal: number): number => {
			const wants = Math.min(goal, ownTarget(contrast(accent, shade), goal)) - 1e-9;
			return weakestHalo(shadowed, (trial) => carried(against, strength, haloCover(layers, trial), wants, relief, shade));
		};
		const linkHalo = shadowFor(needs.halo?.text, small);
		return {
			color, strength, halo, large: shadowFor(needs.halo?.heading, big), plate: plate / HALO_STEPS, relief, natural,
			heading: accent, link: accent, accentShade, linkHalo, legible: { ...legible, accent: legibleIn(accent, shade, { strength, relief }, linkHalo) },
		};
	}
	const linked = Math.min(small, most) - 1e-9;
	const link = accented(haloCover(needs.halo?.text, halo), linked);
	// A heading is large and bold. It reads at less contrast, and the same shadow is denser beside its thick strokes,
	// so it gets along with less of it than small text on the same veil.
	const target = Math.min(big, most) - 1e-9;
	const besideHeading = (share: number): number => haloCover(needs.halo?.heading, halo * share);
	const heading = accented(besideHeading(inked(firm, besideHeading(HEADING_HALO), target) ? HEADING_HALO : 1), target);
	const large = weakestHalo(shadowed, (trial) => inked(heading, haloCover(needs.halo?.heading, trial), target));
	return { color, strength, halo, large: Math.min(halo, large), plate: plate / HALO_STEPS, relief, natural, heading, link, accentShade, linkHalo: halo, legible };
}

/** What a colour of the user's own has to reach, when it can have `most` at best and the guard asks for `asked`. Large text needs 3, so it asks for that wherever it can have it. The strict guard gets what it asks for, if that is possible. */
function ownTarget(most: number, asked: number): number {
	if (asked > USUAL_RATIO && most >= asked) return asked;
	return Math.max(Math.min(LARGE_RATIO, most), 1 + (most - 1) * OWN_PART);
}

/**
 * The veil of a capsule. Its icons have no shadow, so the veil alone has to carry
 * them. A capsule over a part of the picture that the ink of the page does not suit
 * shows the other one instead, on a veil from the other end of the scale, and stays
 * clear that way.
 */
export function capsuleVeil(behind: Behind, needs: VeilNeeds, page: PageVeil, gain = TURN_GAIN): CapsuleVeil {
	const { tint, text, background, dark, ratio } = needs;
	// The veil of a capsule is fitted to a title with the first eight layers of the shadow in full. It has to carry
	// the icons anyway, so the title often needs far less shadow than that, which is found afterwards.
	const full = needs.halo ? 1 : 0;
	if (ratio === 0) return { color: page.color, strength: needs.veil, halo: full, large: full, plate: 0, relief: page.relief, turned: false, ink: text, natural: page.natural };
	// A capsule is so small that all of its title can lie on the one bright spot behind it, so nothing is spared here.
	const everywhere = asker(behind);
	// A capsule is drawn without the relief of the page, so nothing of that lies under its title and icons.
	const readsUnder = (reads: Reading, color: Rgb, strength: number, halo: number, shade: Rgb): ((picture: Rgb) => number) => {
		const light = lightBehindText(color, strength, { lift: 0, dim: 0, cover: haloCover(needs.halo?.text, halo), shade });
		return (picture) => reads(light(picture));
	};
	/** An ink on the colour that suits it: how well it reads on any other, and what it has to reach. */
	const inkOn = (ink: Rgb, natural: Rgb): { natural: Rgb; reads: Reading; reading: number; marks: number } => {
		const reads = contrastAgainst(ink);
		const most = reads(luminance(natural));
		return { natural, reads, reading: Math.min(ratio, most) - 1e-9, marks: Math.min(needs.marks, most) - 1e-9 };
	};
	type Ink = ReturnType<typeof inkOn>;
	const carries = ({ natural, reads, reading, marks }: Ink, color: Rgb, strength: number): boolean =>
		everywhere(readsUnder(reads, color, strength, 0, natural), marks) && everywhere(readsUnder(reads, color, strength, full, natural), reading);
	const thinnest = (ink: Ink, color = ink.natural, from = needs.veil): number => weakest(from, (strength) => carries(ink, color, strength));
	// Which ink suits is a question about the picture, so it is settled in the picture's own colours. A tint has no
	// say in it. The other ink reads the theme the other way round.
	const own = inkOn(text, page.natural);
	const other = needs.other ? inkOn(needs.other.text, needs.other.paper) : inkOn(background, suitedColor(behind.average, { text: background, background: text, ratio, dark: !dark }));
	const [ownStrength, otherStrength] = [thinnest(own), thinnest(other)];
	const turned = otherStrength + gain <= ownStrength;
	const ink = turned ? other : own;
	let [color, strength] = [ink.natural, turned ? otherStrength : ownStrength];
	if (tint) {
		// The tint of the page where that will do, and otherwise as much of it as the veil has room for.
		const limit = tintLimit(needs, thinnest(ink, ink.natural, roomFrom(needs)));
		color = closestTint(turned ? tint : page.color, dark === turned ? WHITE : BLACK, (shade) => carries(ink, shade, limit));
		strength = thinnest(ink, color);
	}
	let step = 0;
	while (step < HALO_STEPS * full && !everywhere(readsUnder(ink.reads, color, strength, step / HALO_STEPS, ink.natural), ink.reading)) step += 1;
	const halo = step / HALO_STEPS;
	return { color, strength, halo, large: halo, plate: 0, relief: page.relief, turned, ink: turned ? needs.other?.text ?? background : text, natural: ink.natural };
}

/**
 * The veils of the capsules, one for each. They lie side by side, so they should
 * not differ for nothing: where one has turned, the others follow if that costs
 * them no veil.
 */
export function capsuleVeils(behind: readonly Behind[], needs: VeilNeeds, page: PageVeil): CapsuleVeil[] {
	const alone = behind.map((seen) => capsuleVeil(seen, needs, page));
	if (!alone.some(({ turned }) => turned)) return alone;
	return alone.map((veil, index) => {
		const seen = behind[index];
		if (veil.turned || !seen) return veil;
		const following = capsuleVeil(seen, needs, page, 0);
		return following.strength > veil.strength ? veil : following;
	});
}

/** On a page whose text has a colour of the user's own, the ink that capsules have without that is another one than that of the page. */
function turnedAll(veils: readonly CapsuleVeil[]): CapsuleVeil[] {
	return veils.map((veil) => ({ ...veil, turned: true }));
}

/**
 * The capsules of a page whose text has a colour of the user's own. Their glass stays what
 * it is without that colour. Null if it does not read in all of them. They lie side by side,
 * so then none of them shows it.
 */
export function capsulesInOwn(behind: readonly Behind[], usual: readonly CapsuleVeil[], needs: VeilNeeds): CapsuleVeil[] | null {
	const colored = usual.map((veil, index) => {
		const seen = behind[index];
		return seen ? capsuleInOwn(seen, veil, needs) : veil;
	});
	return colored.some(({ turned }) => turned) ? null : colored;
}

/** One of them by itself. */
export function capsuleInOwn(behind: Behind, usual: CapsuleVeil, needs: VeilNeeds): CapsuleVeil {
	const everywhere = asker(behind);
	const reads = contrastAgainst(needs.text);
	const shade = needs.paper ?? usual.natural;
	const carries = (halo: number, target: number): boolean => {
		const light = lightBehindText(usual.color, usual.strength, { lift: 0, dim: 0, cover: haloCover(needs.halo?.text, halo), shade });
		return everywhere((picture) => reads(light(picture)), target - 1e-9);
	};
	const reading = Math.min(needs.ratio || LARGE_RATIO, ownTarget(reads(luminance(shade)), needs.ratio));
	const strongest = needs.halo ? HALO_STEPS : 0;
	let step = 0;
	// A pale shadow on deep glass, or the other way round, can also do harm. So this is not only a search for enough of it.
	while (step <= strongest && !carries(step / HALO_STEPS, reading)) step += 1;
	// Another ink costs the picture nothing, so without a guard too it is there for a colour that would be lost.
	if (step > strongest || !carries(0, needs.marks || LARGE_RATIO)) return { ...usual, turned: true };
	return { ...usual, turned: false, ink: needs.text, natural: shade, halo: step / HALO_STEPS, large: step / HALO_STEPS };
}

/**
 * The page with the space around its glass, down to the end of the picture. That does not change with the space, so the
 * wallpaper is judged by all of it, and the glass can be made smaller without a change of colours. The glass alone would
 * not tell where it ends, because more is left free below it where the status bar lies.
 */
export function withMargin({ x, y, width }: Pick<LensShape, 'x' | 'y' | 'width'>, end: number): Box {
	return { x: 0, y: y - x, width: width + x * 2, height: end - y + x };
}

/** Where these panels lie in a picture that has `perX` and `perY` pixels to one of CSS. */
function boxesOf(panels: readonly Box[], perX: number, perY = perX): Box[] {
	return panels.map(({ x, y, width, height }) => ({ x: x * perX, y: y * perY, width: width * perX, height: height * perY }));
}

/** The colours that take the place of the theme's. */
function adapted(mood: Mood, tint: Rgb | null, lightText: boolean): Pick<GlassFinish, 'dark' | 'text' | 'background'> & Pick<VeilNeeds, 'accent' | 'paper' | 'other'> {
	const [own, other] = [inksFor(mood, tint, lightText), inksFor(mood, tint, !lightText)];
	return { dark: lightText, text: own.text, accent: { wanted: own.accent, firm: own.firm }, background: own.paper, paper: own.paper, other: { text: other.text, paper: other.paper } };
}

/** What the glass and the text of a page look like, and the veil that goes with it. */
export interface PageDress {
	finish: GlassFinish;
	needs: VeilNeeds;
	page: PageVeil;
}

/**
 * Gives the text of a page its side. The mood of the wallpaper says which. That
 * is not enough for tinted glass without a shadow of the text: a tint gives way by
 * a different amount under light and under dark text, and on the wrong side it can
 * end as a slab on which the chosen veil has no say. So there both are tried.
 */
function usualDress(behind: Behind, finish: GlassFinish, mood: Mood | null): PageDress {
	const wear = (own: GlassFinish): PageDress => {
		const needs: VeilNeeds = { ...own, ...underText(reliefFor(own), own) };
		return { finish: own, needs, page: veilFor(behind, needs) };
	};
	if (!mood) return wear(finish);
	const on = (lightText: boolean): PageDress => wear({ ...finish, ...adapted(mood, finish.tint, lightText) });
	const usual = on(takesLightText(mood, finish.dark));
	if (!finish.tint || finish.halo) return usual;
	const other = on(!usual.finish.dark);
	return other.page.strength + TURN_GAIN <= usual.page.strength ? other : usual;
}

/**
 * The colours of a page, and `usual`, which is the same page without those that the user
 * has chosen. Such a colour is used as it is, and the glass stays what it is without it,
 * so that the choice of a colour never covers more of the wallpaper. As it was chosen, it
 * can be light on a bright picture, or dark on a dark one. What makes it read there is a
 * shadow of the other kind, which looks like a sticker. So it is used as it is only where
 * the user has asked for that. Otherwise it goes along with the glass (`fitting`). `deep`
 * says whether the glass shows more of the dark end of the scale. A draft gives the
 * colours the `known` sides as long as the glass has not turned, whatever that costs them
 * for a moment.
 */
export function dressPage(
	behind: Behind,
	finish: GlassFinish,
	mood: Mood | null,
	known: OwnSides | null = null,
	{ lead = null, wasFitted = null }: Pick<BakeJob, 'lead' | 'wasFitted'> = {},
): PageDress & { usual: PageDress; deep: boolean; sides: OwnSides | null } {
	const usual = usualDress(behind, finish, finish.adapt ? mood : null);
	const own = finish.own ?? { text: null, accent: null, exact: false };
	const { dark } = usual.needs;
	if (!own.text && !own.accent) return { ...usual, usual, deep: dark, sides: null };
	const kept = known?.glass === dark ? known : null;
	const reading = finish.ratio || LARGE_RATIO;
	const asked = (part: keyof Legible, least: number): Rgb | null => {
		const color = own[part];
		if (!color || own.exact) return color;
		// In the parts of one window it has the same shade. Where that would be lost, it goes on from there.
		const shared = lead?.own?.dark === dark ? lead.own[part] : null;
		if (shared && readerOn(behind, usual)(shared, finish.ratio > 0 ? STRONGEST_HALO / HALO_STEPS : 1, Math.min(reading, LARGE_RATIO))) return shared;
		return fitting(behind, usual, shared ?? color, least, kept?.fitted[part], wasFitted?.[part]);
	};
	const [text, accent] = [asked('text', reading), asked('accent', Math.max(LARGE_RATIO, reading * LINK_SHARE))];
	const isOther = (shade: Rgb | null, chosen: Rgb | null): boolean => shade !== null && chosen !== null && rgbToHex(shade) !== rgbToHex(chosen);
	const fitted = { text: isOther(text, own.text), accent: isOther(accent, own.accent) };
	const inks = mood && { light: adapted(mood, finish.tint, true), dark: adapted(mood, finish.tint, false) };
	/** The colour of a shadow around light or around dark text. On the side of the page's own text it is that of its glass. */
	const shadeAround = (light: boolean): Rgb => {
		if (light === dark) return usual.page.natural;
		if (inks) return inks[light ? 'light' : 'dark'].background;
		return suitedColor(behind.average, { text: finish.background, background: finish.text, ratio: finish.ratio, dark: light });
	};
	// Where the theme has the say, its light text can stand on a thin veil with a bright picture behind it.
	const deep = finish.adapt ? dark : remoteness(behind, usual.page, shadeAround(true)) < remoteness(behind, usual.page, shadeAround(false));
	/**
	 * Whether an ink counts as light text, with a dark shadow. The shadow that goes with the
	 * glass is hardly seen on it, so an ink keeps that as long as it reads there. A rose in
	 * the middle of the scale would otherwise get a black outline on a bright picture.
	 */
	const isLight = (ink: Rgb): boolean => {
		if (!own.exact || contrast(ink, shadeAround(deep)) >= OWN_SIDE) return deep;
		return contrast(ink, shadeAround(true)) > contrast(ink, shadeAround(false));
	};
	/** The page with each of the two colours as light text or as dark. */
	const wearing = (light: boolean, lightAccent: boolean): Pick<PageDress, 'needs' | 'page'> & { sides: OwnSides } => {
		let { needs } = usual;
		if (text) {
			const paper = shadeAround(light);
			const { accent: suited } = (inks ?? { light: needs, dark: needs })[light ? 'light' : 'dark'];
			needs = { ...needs, dark: light, text, background: paper, paper, accent: suited, ...underText(reliefFor(usual.finish), { depth: finish.depth, dark: light }), glass: usual.page };
		}
		if (accent) needs = { ...needs, ownAccent: { color: accent, shade: shadeAround(lightAccent) } };
		return { needs, page: veilFor(behind, needs), sides: { text: light, accent: lightAccent, glass: dark, fitted } };
	};
	const { text: light, accent: lightAccent } = kept ?? { text: text ? isLight(text) : dark, accent: accent ? isLight(accent) : dark };
	let worn = wearing(light, lightAccent);
	/** Whether a colour that is lost in its shadow could do better in the other one. */
	const isLostIn = (ink: Rgb | null, side: boolean, reads: boolean): boolean => ink !== null && !reads && contrast(ink, shadeAround(!side)) > contrast(ink, shadeAround(side));
	const [turnText, turnAccent] = [isLostIn(text, light, worn.page.legible.text), isLostIn(accent, lightAccent, worn.page.legible.accent)];
	if (finish.halo && own.exact && !kept && (turnText || turnAccent)) {
		const turned = wearing(light !== turnText, lightAccent !== turnAccent);
		const [helpsText, helpsAccent] = [turnText && turned.page.legible.text, turnAccent && turned.page.legible.accent];
		worn = helpsText === turnText && helpsAccent === turnAccent ? turned : wearing(light !== helpsText, lightAccent !== helpsAccent);
	}
	const { needs, page, sides } = worn;
	// Without a shadow nothing helps a text that does not read, and headings that follow it would be lost as well. What lies on their colour, like the tick in a box, goes with them.
	if (!finish.halo && !accent && !page.legible.text) Object.assign(page, { heading: usual.page.heading, link: usual.page.link, accentShade: usual.page.accentShade });
	return { finish: usual.finish, needs, page, usual, deep, sides };
}

/**
 * A colour of the user's own as this glass can do with it. One that reads there stays as it
 * is. Any other keeps its hue, and gets light or dark enough to read well, but no more than
 * the text of the page is. Where it is `known` which of the two it was, it stays that while
 * something is dragged.
 */
function fitting(behind: Behind, dress: PageDress, asked: Rgb, least: number, known?: boolean, wasFitted = false): Rgb {
	const { needs, page } = dress;
	const { halo, ratio, dark } = needs;
	const { l, c, h } = rgbToOklch(asked);
	const [end, shade] = [rgbToOklch(needs.text).l, rgbToOklch(page.natural).l];
	if (known === false || (dark ? l >= end : l <= end)) return asked;
	const strongest = STRONGEST_HALO / HALO_STEPS;
	const isStrict = ratio > USUAL_RATIO;
	// Around a night sky nobody sees the shadow however strong it is, so there it can help as much as it likes. Elsewhere
	// it would look like a sticker, and the first eight layers have to do. Without a guard there are no others.
	const isHidden = ratio > 0 && halo !== null && remoteness(behind, page, page.natural) * haloCover(halo.text, strongest) < (wasFitted ? OWN_HIDDEN.again : OWN_HIDDEN.first);
	const target = isHidden && !isStrict ? Math.min(least, LARGE_RATIO) : least;
	const readsWith = readerOn(behind, dress);
	const reads = (ink: Rgb, distance: number): boolean =>
		Math.abs(rgbToOklch(ink).l - shade) >= distance && contrast(ink, page.natural) >= least && readsWith(ink, isHidden || isStrict ? strongest : 1, target);
	// Without a guard the shadow is there in full, whether a colour needs it or not.
	const goesWithout = (ratio > 0 || !halo) && readsWith(asked, 0, least);
	if (known === undefined && (goesWithout || reads(asked, OWN_DISTANCE.least))) return asked;
	// A pastel has as much colour as there can be at its lightness. With no more than that it would be a grey once it is dark.
	const lively = dark ? c : Math.max(c, accentChroma(c));
	return closestOn((share) => oklchToRgb({ l: l + (end - l) * share, c: c + (lively - c) * share, h }), (ink) => reads(ink, OWN_DISTANCE.goal));
}

/** Answers whether an ink has the `wanted` contrast on this glass, with a share of the shadow that text has there. */
function readerOn(behind: Behind, { needs, page }: PageDress): (ink: Rgb, strength: number, wanted: number) => boolean {
	const { lift, dim, halo, spared, eased } = needs;
	const everywhere = asker(behind, spared, eased);
	return (ink, strength, wanted) => {
		const light = lightBehindText(page.color, page.strength, { lift, dim, cover: haloCover(halo?.text, strength), shade: page.natural }, page.relief);
		const against = contrastAgainst(ink);
		return everywhere((picture) => against(light(picture)), wanted);
	};
}

/** Moves a color towards the theme's background until text can be read on it. */
export function readableTint(tint: Rgb, { text, background, ratio }: Pick<GlassFinish, 'text' | 'background' | 'ratio'>): Rgb {
	const target = Math.min(ratio, contrast(text, background));
	for (let share = 0; share < 1; share += 0.05) {
		const color = mix(background, tint, share);
		if (contrast(text, color) >= target) return color;
	}
	return background;
}

/** The picture's own colour as text can have it behind it. No other lets a veil be much thinner. */
function suitedColor(average: Rgb, theme: Pick<GlassFinish, 'text' | 'background' | 'ratio' | 'dark'>): Rgb {
	return readableTint(matchedVeil(average, theme.background, theme.dark), theme);
}

/** Where to begin the search for the veil that the picture's own colour needs, when that decides how much a tint may take. */
function roomFrom({ halo, veil }: Pick<VeilNeeds, 'halo' | 'veil'>): number {
	return halo ? veil : Math.max(0, veil - TINT_ROOM);
}

/** The strongest veil that a tint may take: the one that was chosen, or what the picture's own colour needs, with `TINT_ROOM` on top on glass without a shadow of the text. */
function tintLimit(needs: Pick<VeilNeeds, 'halo' | 'veil'>, needed: number): number {
	if (needed <= roomFrom(needs)) return needs.veil;
	return Math.min(1, needed + (needs.halo ? 0 : TINT_ROOM));
}

/** The shade closest to the colour that was asked for that passes, on the way to `limit`, which is black or white. */
function closestTint(asked: Rgb, limit: Rgb, passes: (color: Rgb) => boolean): Rgb {
	return passes(asked) ? asked : closestOn((share) => mix(limit, asked, share), passes);
}

/** The first color that passes on a way from 0, where none does, to 1. */
function closestOn(way: (share: number) => Rgb, passes: (color: Rgb) => boolean): Rgb {
	let [fails, works] = [0, TINT_STEPS];
	while (works - fails > 1) {
		const middle = Math.floor((fails + works) / 2);
		if (passes(way(middle / TINT_STEPS))) works = middle;
		else fails = middle;
	}
	return way(works / TINT_STEPS);
}

/** The outline of a shape, drawn in by `inset` px, or out where that is less than nothing. */
export function trace(path: CanvasPath, shape: LensShape, inset: number, density: number): void {
	const width = Math.max(0, shape.width - inset * 2);
	const height = Math.max(0, shape.height - inset * 2);
	const radius = Math.max(0, Math.min(shape.radius - inset, width / 2, height / 2));
	path.roundRect((shape.x + inset) * density, (shape.y + inset) * density, width * density, height * density, radius * density);
}

function outline(paint: CanvasRenderingContext2D, shape: LensShape, inset: number, density: number): void {
	paint.beginPath();
	trace(paint, shape, inset, density);
}

/** How the bent edge changes from the outside (index 0) to where the glass is flat. */
interface EdgeProfile {
	shift: Float32Array;
	/** 0 shows the bent picture, 1 the flat glass. */
	settle: Float32Array;
	cover: Float32Array;
	glow: Float32Array;
}

function edgeTable(read: (share: number, index: number) => number): Float32Array {
	return Float32Array.from({ length: BEND_STEPS + 1 }, (_, index) => read(index / BEND_STEPS, index));
}

/** What every edge has in common, whatever its panel and its veil, so it is worked out once. */
const BENDS = bendTable(BEND_STEPS);
const SETTLE = edgeTable((share) => smoothstep(0.08, 1, share));
const GLOW = edgeTable((share) => (1 - share) ** 8 * 0.2);

/** `veiled` is the share of the edge after which the veil is whole. */
function edgeProfile(veil: number, travel: number, veiled: number): EdgeProfile {
	return {
		shift: edgeTable((_, index) => (BENDS[index] ?? 0) * travel),
		settle: SETTLE,
		// The veil thins out towards the edge, which is what makes the edge look like clear glass.
		cover: edgeTable((share) => veil * (0.72 + 0.28 * smoothstep(0.08, veiled, share))),
		glow: GLOW,
	};
}

export function bakeGlass(target: HTMLCanvasElement, job: BakeJob): BakeResult {
	const { density, panels, rough } = job;
	const { width, height } = job.picture;
	const result = sheet(width, height);
	// Pictures can have holes, and the page behind them is what shows there.
	result.fillStyle = rgbToHex(job.finish.background);
	result.fillRect(0, 0, width, height);
	result.drawImage(job.picture, 0, 0);
	const light = result.getImageData(0, 0, width, height);
	const [pages, capsules] = [panels.filter(({ capsule }) => !capsule), panels.filter(({ capsule }) => capsule)];
	const { blur } = job.finish;
	const vivid = vividFor(blur);
	const soft = soften(result.canvas, blur * density, vivid);
	const sharp = 1 - smoothstep(0, SOFT_FROM, blur);
	const blurred = sharp < 1 ? soft.getImageData(0, 0, soft.canvas.width, soft.canvas.height) : null;
	// Without blur the middle of a panel shows the picture as it is.
	const through = blurred ?? light;
	const dress = job.dress?.inks.length === capsules.length ? job.dress : dressFor(job, light, through, pages, capsules);
	const { finish, needs, page, deep, mood, sides, inks } = dress;
	const veilOf = (panel: GlassPanel): Veil => inks[capsules.indexOf(panel)] ?? page;
	const relief = sheet(Math.ceil(width * RELIEF_SCALE), Math.ceil(height * RELIEF_SCALE));
	const kept = reliefFor(finish, page.relief);
	// A capsule is too thin for any of this: its relief would be two pixels of noise along its edge.
	for (const panel of pages) paintRelief(relief, panel, density * RELIEF_SCALE, finish.depth, kept);

	if (finish.shadow > 0) {
		for (const panel of job.beside ?? []) paintShadowAround(result, panel, density, finish);
		if (job.under) paintFadingShadows(result, panels, density, finish);
		else for (const panel of panels) paintShadow(result, panel, density, finish);
	}
	const shaded = finish.shadow > 0 ? result.getImageData(0, 0, width, height) : light;
	for (const panel of panels) paintBody(result, soft.canvas, relief.canvas, panel, density, veilOf(panel), rough);
	const lying = relief.getImageData(0, 0, relief.canvas.width, relief.canvas.height);
	const edge = { light: pixelsOf(light), blurred: blurred && pixelsOf(blurred), shaded: pixelsOf(shaded), lying: pixelsOf(lying), density, vivid, highlight: finish.highlight, dark: finish.dark, sharp, rough };
	for (const panel of panels) paintEdge(result, panel, veilOf(panel), edge);
	if (job.isLoose) cutOut(result, panels, density, finish);

	target.width = width;
	target.height = height;
	target.getContext('2d')?.drawImage(result.canvas, 0, 0);
	return {
		veil: page.strength,
		color: page.natural,
		halo: page.halo,
		haloLarge: page.large,
		plate: page.plate,
		dark: needs.dark,
		deep,
		text: needs.text,
		heading: page.heading,
		link: page.link,
		accentShade: page.accentShade,
		haloLink: page.linkHalo,
		legible: page.legible,
		mood,
		sides,
		capsules: inks.map(inkOf),
		plain: dress.plain && dress.plain.map(inkOf),
		dress,
	};
}

function inkOf({ turned, ink, natural, halo }: CapsuleVeil): CapsuleInk {
	return { turned, ink, color: natural, halo };
}

/** Looks at the picture behind the panels, as it is (`light`) and as it shows through the glass, and works out all the colours. */
function dressFor(job: BakeJob, light: ImageData, through: ImageData, pages: readonly GlassPanel[], capsules: readonly GlassPanel[]): Dress {
	const { density, panels, rough, lead } = job;
	const { width, height } = light;
	const [perX, perY] = [(through.width / width) * density, (through.height / height) * density];
	// The pixels of a draft are half as wide as the squares or more, and taking them one by one is several times as fast.
	// It sees fine lines a little too well for it, the more so the sharper the screen, until the finished drawing comes.
	const behind = (shapes: readonly GlassPanel[]): Behind => {
		const key = JSON.stringify(shapes.map(({ x, y, width: across, height: down }) => [x, y, across, down]));
		const found = job.seen?.get(key) ?? coloursBehind(through, boxesOf(shapes, perX, perY), rough ? 1 : PROBE_CELL * perX);
		job.seen?.set(key, found);
		return found;
	};
	const inksOn = ({ needs, usual }: Pick<Dress, 'needs' | 'usual'>): Pick<Dress, 'inks' | 'plain'> => {
		const behindEach = capsules.map((capsule) => behind([capsule]));
		const plain = capsuleVeils(behindEach, usual.needs, usual.page);
		if (!needs.glass) return { inks: plain, plain: null };
		const own = capsulesInOwn(behindEach, plain, needs);
		return own ? { inks: own, plain: turnedAll(plain) } : { inks: turnedAll(plain), plain: null };
	};
	if (job.under) return { ...job.under, ...inksOn(job.under) };
	// A layout without a page of its own is judged by all that there is.
	const main = pages.length > 0 ? pages : panels;
	// From the picture without its blur, so that no slider of the glass can change the answer. Only where the glass has
	// a tint do veil and blur have a say. A colour of the user's own for the text asks for it too, whoever has the say in
	// the glass: headings and links take theirs from it.
	const { adapt, tint, veil } = job.finish;
	// Around a page the hues are those of the whole wallpaper, and only the brightness of this piece is asked for.
	const own = adapt || job.finish.own?.text ? (job.mood ?? moodOf(light, boxesOf(main.map((panel) => withMargin(panel, height / density)), density), tint && { tint, strength: veil }, !lead)) : null;
	const mood = own && lead ? moodWithin(own, lead) : own;
	const { finish, needs, page, usual, deep, sides } = dressPage(behind(main), { ...job.finish, dark: (adapt ? lead?.dark : null) ?? job.finish.dark }, mood, job.sides, job);
	return { finish, needs, page, usual, deep, mood: own, sides, ...inksOn({ needs, usual }) };
}

/** The wide shadow of a panel: how far it falls to the right and down, and how soft it is, px. The further the picture lies behind the glass, the more of all that. */
function wideShadow({ height }: Pick<LensShape, 'height'>, depth: number): { right: number; down: number; blur: number } {
	const down = Math.min(16, height * 0.1) * (0.75 + 0.85 * depth);
	return { right: down * 0.6 * depth, down, blur: Math.min(60, height * 0.35) * (0.85 + 0.5 * depth) };
}

/** Where the shadow of a panel can be seen, or null for glass without one. What is left of it beyond that is less than two steps of a channel in a hundred. */
export function shadowBox(panel: Box, { shadow, depth }: Pick<GlassFinish, 'shadow' | 'depth'>): Box | null {
	if (shadow === 0) return null;
	const { right, down, blur } = wideShadow(panel, depth);
	const soft = blur * SEEN_BLUR;
	return { x: panel.x + right - soft, y: panel.y + down - soft, width: panel.width + soft * 2, height: panel.height + soft * 2 };
}

/** Panels that throw their shadows together. Capsules above a page come with the strip that they lie in and the note that this is the top of. */
export interface Cast {
	panels: readonly GlassPanel[];
	strip: { within: Box; note: Box } | null;
}

/**
 * Draws nothing but the shadows of panels, for wallpaper that lies between two parts of a window. They are so soft that a
 * sheet of few pixels will do.
 *
 * At rest the sheet shows only where no pane is, because the picture of a pane has no holes. Glass that is fitted to
 * another place has a clear canvas around its panels (`refit.ts`), and there the sheet shows as well. So within a note
 * it has to say what the pictures say. The strip above a page lets the shadows of its own capsules fade on their way
 * down, and the page below it has none of them. Every other shadow is whole in both.
 */
export function paintShadows(target: HTMLCanvasElement, { width, height }: Size, casts: readonly Cast[], finish: Pick<GlassFinish, 'shadow' | 'depth'>): void {
	target.width = Math.max(1, Math.round(width * SHADOW_SCALE));
	target.height = Math.max(1, Math.round(height * SHADOW_SCALE));
	const paint = target.getContext('2d');
	if (!paint || finish.shadow === 0) return;
	for (const { panels } of casts) for (const panel of panels) paintShadow(paint, panel, SHADOW_SCALE, finish);
	for (const cast of casts) if (cast.strip) paintInNote(paint, cast.panels, cast.strip, casts, finish);
	// The panels themselves are drawn elsewhere, and are on their way there for a moment when something moves.
	paint.globalCompositeOperation = 'destination-out';
	for (const { panels } of casts) {
		for (const panel of panels) {
			outline(paint, panel, 0, SHADOW_SCALE);
			paint.fill();
		}
	}
}

/**
 * Paints the shadows within a note again, this time without what its own capsules throw below their strip, and with
 * what they throw within it fading out as in the picture of the strip (`paintFadingShadows`).
 *
 * Only pixels that lie in the note with all that they show are touched. The sheet is drawn larger than it is, so a pixel
 * shows half a pixel further out than it lies. And it is not stretched by quite what it was painted for: its width is
 * rounded to whole pixels, and the window need not be a whole number of CSS pixels wide either, so at the far end of
 * the window a pixel of the sheet can show two thirds of its width from where its number says. One and a half pixels
 * are left for both (`WELL_WITHIN`). What shows beside a note at rest, where a theme leaves room, is then made of the
 * pixels beside these, and those keep every value that they always had. A shadow that is drawn within an outline comes
 * out a little different from the same one drawn whole, so drawing the whole sheet in parts would not have done that.
 */
function paintInNote(paint: CanvasRenderingContext2D, capsules: readonly GlassPanel[], { within, note }: NonNullable<Cast['strip']>, casts: readonly Cast[], finish: Pick<GlassFinish, 'shadow' | 'depth'>): void {
	const [left, top] = [Math.ceil(note.x * SHADOW_SCALE + WELL_WITHIN), Math.ceil(note.y * SHADOW_SCALE + WELL_WITHIN)];
	const [right, bottom] = [Math.floor((note.x + note.width) * SHADOW_SCALE - WELL_WITHIN), Math.floor((note.y + note.height) * SHADOW_SCALE - WELL_WITHIN)];
	const end = Math.min(bottom, (within.y + within.height) * SHADOW_SCALE);
	if (capsules.length === 0 || right <= left || end <= top) return;
	const { width, height } = paint.canvas;
	paint.save();
	paint.beginPath();
	paint.rect(left, top, right - left, bottom - top);
	paint.clip();
	paint.clearRect(0, 0, width, height);
	// Those that fade first, while nothing else is there that would fade with them. In whole rows of pixels: of a row that
	// the outline covers in part, that part of the shadows would be left as it is.
	paint.save();
	paint.beginPath();
	paint.rect(left, top, right - left, Math.ceil(end) - top);
	paint.clip();
	for (const capsule of capsules) paintShadow(paint, capsule, SHADOW_SCALE, finish);
	fadeOut(paint, Math.min(end - 1, Math.max(...capsules.map((capsule) => (capsule.y + capsule.height) * SHADOW_SCALE))), end);
	paint.restore();
	for (const { panels } of casts) if (panels !== capsules) for (const panel of panels) paintShadow(paint, panel, SHADOW_SCALE, finish);
	paint.restore();
}

/** Lets all that is on a sheet fade out between two heights, and leaves nothing of it below. */
function fadeOut(paint: CanvasRenderingContext2D, from: number, until: number): void {
	const fade = paint.createLinearGradient(0, from, 0, until);
	fade.addColorStop(0, '#000');
	fade.addColorStop(1, 'transparent');
	paint.globalCompositeOperation = 'destination-in';
	paint.fillStyle = fade;
	paint.fillRect(0, 0, paint.canvas.width, paint.canvas.height);
}

/** Leaves nothing of a drawing but the panels, on a clear ground that has their shadows. */
function cutOut(paint: CanvasRenderingContext2D, panels: readonly GlassPanel[], density: number, finish: GlassFinish): void {
	paint.save();
	paint.globalCompositeOperation = 'destination-in';
	paint.beginPath();
	for (const panel of panels) trace(paint, panel, 0, density);
	paint.fill();
	paint.globalCompositeOperation = 'destination-over';
	if (finish.shadow > 0) for (const panel of panels) paintShadow(paint, panel, density, finish);
	paint.restore();
}

/** The shadows of capsules above a page. They fade on their way down, because the page below them is a picture of its own, which would cut them off. */
function paintFadingShadows(paint: CanvasRenderingContext2D, capsules: readonly GlassPanel[], density: number, finish: GlassFinish): void {
	if (capsules.length === 0) return;
	const { width, height } = paint.canvas;
	const layer = sheet(width, height);
	for (const capsule of capsules) paintShadow(layer, capsule, density, finish);
	fadeOut(layer, Math.min(height - 1, Math.max(...capsules.map((capsule) => (capsule.y + capsule.height) * density))), height);
	paint.drawImage(layer.canvas, 0, 0);
}

/** The shadow of a panel in another part of the window, and nothing where the panel itself lies. While a sidebar folds, the two can overlap. */
function paintShadowAround(paint: CanvasRenderingContext2D, panel: GlassPanel, density: number, finish: Pick<GlassFinish, 'shadow' | 'depth'>): void {
	const around = new Path2D();
	around.rect(0, 0, paint.canvas.width, paint.canvas.height);
	trace(around, panel, 0, density);
	paint.save();
	paint.clip(around, 'evenodd');
	paintShadow(paint, panel, density, finish);
	paint.restore();
}

/** Leaves a black shape where the panel goes, which the body covers. */
export function paintShadow(paint: CanvasRenderingContext2D, panel: GlassPanel, density: number, { shadow, depth }: Pick<GlassFinish, 'shadow' | 'depth'>): void {
	const { right, down, blur } = wideShadow(panel, depth);
	paint.save();
	paint.shadowColor = `rgb(0 0 0 / ${shadow * 30}%)`;
	paint.shadowBlur = blur * density;
	paint.shadowOffsetX = right * density;
	paint.shadowOffsetY = down * density;
	paint.fillStyle = '#000';
	outline(paint, panel, 1, density);
	paint.fill();
	// A second shadow close to the glass, dark at its edge and gone within the margin. The wide one alone only dims
	// what lies around the panel; this one is what lifts the panel off the picture.
	const close = Math.min(6, panel.height * 0.08) * (0.5 + depth);
	paint.shadowColor = `rgb(0 0 0 / ${shadow * 40}%)`;
	paint.shadowBlur = Math.min(16, panel.height * 0.2) * density;
	paint.shadowOffsetX = close * 0.6 * depth * density;
	paint.shadowOffsetY = close * density;
	paint.fill();
	paint.restore();
}

/**
 * What gives a panel its thickness, on a clear layer that lies on the glass: the
 * shadow that the near edge throws onto the picture below, the light that the
 * far edge gathers, and a faint reflection on the face.
 */
function paintRelief(paint: CanvasRenderingContext2D, panel: GlassPanel, density: number, depth: number, { shade, glow, sheen }: Relief): void {
	if (shade + glow + sheen === 0) return;
	const size = Math.min(1, Math.min(panel.width, panel.height) / RELIEF_FULL);
	const reach = reliefReach(depth) * size * density;
	const { width, height } = paint.canvas;
	// Everything but the panel, which throws its shadows into the panel.
	const around = new Path2D();
	around.rect(-width, -height, width * 3, height * 3);
	trace(around, panel, 0.5, density);
	// Only the shadows are wanted. The shape itself would leave a dark line where its soft outline meets that of the
	// clip, so it stands far off the sheet and its shadows fall back. Offsets of shadows do not move with the sheet.
	const far = width * 4;

	paint.save();
	outline(paint, panel, 0.5, density);
	paint.clip();
	paint.translate(-far, 0);
	paint.fillStyle = '#000';
	paint.shadowColor = `rgb(0 0 0 / ${shade * 100}%)`;
	paint.shadowBlur = reach * SHADE_BLUR;
	paint.shadowOffsetX = far - LIGHT.x * reach * SHADE_OFFSET;
	paint.shadowOffsetY = -LIGHT.y * reach * SHADE_OFFSET;
	paint.fill(around, 'evenodd');
	paint.shadowColor = `rgb(255 255 255 / ${glow * 100}%)`;
	paint.shadowBlur = reach * GLOW_BLUR;
	paint.shadowOffsetX = far + LIGHT.x * reach * GLOW_OFFSET;
	paint.shadowOffsetY = LIGHT.y * reach * GLOW_OFFSET;
	paint.fill(around, 'evenodd');
	paint.translate(far, 0);
	paint.shadowColor = 'transparent';
	if (sheen > 0) paintSheen(paint, panel, density, sheen);
	paint.restore();
}

/** The reflection on the face of a panel, strongest at the corner that the light comes from. It covers all that the canvas is clipped to. */
export function paintSheen(paint: CanvasRenderingContext2D, panel: GlassPanel, density: number, sheen: number): void {
	const { width, height } = paint.canvas;
	const [left, top] = [panel.x * density, panel.y * density];
	const length = Math.hypot(panel.width, panel.height) * SHEEN_REACH * density;
	const reflection = paint.createLinearGradient(left, top, left - LIGHT.x * length, top - LIGHT.y * length);
	reflection.addColorStop(0, `rgb(255 255 255 / ${sheen * 100}%)`);
	reflection.addColorStop(0.45, `rgb(255 255 255 / ${sheen * 30}%)`);
	reflection.addColorStop(1, 'rgb(255 255 255 / 0%)');
	paint.fillStyle = reflection;
	paint.fillRect(0, 0, width, height);
}

/** The flat part: the picture a little larger than beside the glass, the veil over it, and the relief on top. */
function paintBody(paint: CanvasRenderingContext2D, through: HTMLCanvasElement, relief: HTMLCanvasElement, panel: GlassPanel, density: number, veil: Veil, rough: boolean): void {
	const { width, height } = paint.canvas;
	const [centerX, centerY] = [(panel.x + panel.width / 2) * density, (panel.y + panel.height / 2) * density];
	paint.save();
	outline(paint, panel, 0.5, density);
	paint.clip();
	// Enlarging a large picture well takes several times as long as doing it quickly, which a draft has no use for.
	paint.imageSmoothingQuality = rough ? 'low' : 'high';
	paint.save();
	paint.translate(centerX, centerY);
	paint.scale(panel.zoom, panel.zoom);
	paint.translate(-centerX, -centerY);
	paint.drawImage(through, 0, 0, width, height);
	paint.restore();
	paint.globalAlpha = veil.strength;
	paint.fillStyle = rgbToHex(veil.color);
	paint.fillRect(0, 0, width, height);
	paint.globalAlpha = 1;
	paint.imageSmoothingQuality = 'low';
	paint.drawImage(relief, 0, 0, relief.width / RELIEF_SCALE, relief.height / RELIEF_SCALE);
	paint.restore();
}

/** The pixels of a sheet as plain values. An `ImageData` is asked for each of them by a call into the browser, which the edge would make several times for every pixel. */
type Pixels = Pick<ImageData, 'data' | 'width' | 'height'>;

function pixelsOf({ data, width, height }: ImageData): Pixels {
	return { data, width, height };
}

interface EdgePaint {
	/** The wallpaper alone, which the edge bends. */
	light: Pixels;
	/** The wallpaper as the middle shows it, blurred and at its own scale. Null where the middle is sharp. */
	blurred: Pixels | null;
	/** The wallpaper with the shadows, which shows right beside the edge. */
	shaded: Pixels;
	/** Shadows and reflections that lie on the glass, at `RELIEF_SCALE`. */
	lying: Pixels;
	density: number;
	vivid: number;
	highlight: number;
	dark: boolean;
	/** 1 where the flat part shows the picture without blur, so that the edge has to meet it line for line. 0 where it is soft enough for the edge to fade into it. */
	sharp: number;
	/** A draft goes without the colour fringe. */
	rough: boolean;
}

/** How wide the bent edge of a panel is, px. A small panel is all edge. */
export function bezelOf(panel: GlassPanel): number {
	return Math.max(1, Math.min(panel.bezel, panel.width / 2, panel.height / 2));
}

/** Bends the picture in the outer band of a panel and lights its rim, pixel by pixel. */
function paintEdge(paint: CanvasRenderingContext2D, panel: GlassPanel, veil: Veil, { light, blurred, shaded, lying, density, vivid, highlight, dark, sharp, rough }: EdgePaint): void {
	const { width, height, data: around } = shaded;
	const bezel = bezelOf(panel);
	// Text begins a little inside the panel, and the veil has to be whole by then, whether the edge keeps its own or fades into the middle.
	const profile = edgeProfile(veil.strength, panel.thickness * density, Math.min(1, TEXT_INSET / bezel));
	const tint = [veil.color.r, veil.color.g, veil.color.b] as const;
	const bentHere = new Float32Array(3);
	const lyingHere = new Float32Array(4);
	const softHere = new Float32Array(3);
	// Not rounded like the colours beside it: where a pixel lies decides what it shows.
	const edgeHere = new Float64Array(3);
	const outerLine = highlight * (dark ? 0.26 : 0.22);
	const lightSpan = Math.abs(LIGHT.x) + Math.abs(LIGHT.y);
	// A straight side faces the light the same way all along, so only the corners have to ask for every pixel.
	const [facingLeft, facingRight, facingUp, facingDown] = [glint(-1, 0), glint(1, 0), glint(0, -1), glint(0, 1)];
	// The middle of the panel, where a pixel stands for the same spot of the picture inside and outside.
	const centerX = (panel.x + panel.width / 2) * density - 0.5;
	const centerY = (panel.y + panel.height / 2) * density - 0.5;
	const shrink = 1 / panel.zoom;
	for (const [left, top, right, bottom] of edgeBands(panel, bezel, density, width, height)) {
		const across = right - left;
		const tile = paint.getImageData(left, top, across, bottom - top);
		const { data } = tile;
		for (let y = top; y < bottom; y++) {
			for (let x = left; x < right; x++) {
				edgeAt(panel, (x + 0.5) / density, (y + 0.5) / density, edgeHere);
				const depth = edgeHere[0] ?? 0;
				if (depth >= bezel) continue;
				const nx = edgeHere[1] ?? 0;
				const ny = edgeHere[2] ?? 0;
				const at = ((y - top) * across + (x - left)) * 4;
				const coverage = Math.min(1, depth * density + 0.5);
				if (coverage < 1 / 255) {
					// A thin dark line right outside keeps bright glass apart from a bright wallpaper.
					const dim = depth > -OUTER_REACH ? 1 - Math.exp(-(((depth + 0.6) / 0.6) ** 2)) * outerLine : 1;
					for (let channel = 0; channel < 3; channel++) data[at + channel] = (data[at + channel] ?? 0) * dim;
					continue;
				}
				const share = Math.max(0, depth) / bezel;
				const step = Math.round(share * BEND_STEPS);
				const shift = profile.shift[step] ?? 0;
				const settle = profile.settle[step] ?? 1;
				const cover = profile.cover[step] ?? veil.strength;
				const facing = nx === 0 ? (ny < 0 ? facingUp : facingDown) : ny === 0 ? (nx < 0 ? facingLeft : facingRight) : glint(nx, ny);
				// A straight edge faces the light the same way all along, but glass does not shine the same all along it:
				// the light gathers at the corner that faces it, fades along the edge and comes back at the far corner.
				const along = (((x + 0.5) / density - panel.x) / panel.width - 0.5) * 2 * LIGHT.x + (((y + 0.5) / density - panel.y) / panel.height - 0.5) * 2 * LIGHT.y;
				const swept = Math.min(1, Math.abs(along) / lightSpan);
				const sweep = 0.5 + 0.5 * swept * Math.sqrt(swept);
				const line = depth < 3 ? Math.exp(-(((depth - 0.7) / 0.75) ** 2)) : 0;
				const shine = Math.min(1, (line * 0.95 + (profile.glow[step] ?? 0)) * facing * sweep * highlight * 1.25);
				const origin = (y * width + x) * 4;
				const fromX = centerX + (x - centerX) * shrink;
				const fromY = centerY + (y - centerY) * shrink;
				// Where the middle is soft enough, nothing of the sharp picture is left in the edge.
				if (sharp > 0) {
					if (shift > FRINGE_FROM && !rough) {
						for (let channel = 0; channel < 3; channel++) {
							const travel = shift * (DISPERSION[channel] ?? 1);
							sampleAll(light, fromX - nx * travel, fromY - ny * travel, bentHere, channel, channel + 1);
						}
					} else {
						sampleAll(light, fromX - nx * shift, fromY - ny * shift, bentHere, 0, 3);
					}
					const grey = 0.2126 * (bentHere[0] ?? 0) + 0.7152 * (bentHere[1] ?? 0) + 0.0722 * (bentHere[2] ?? 0);
					// As vivid as the middle, which gets this from its filter.
					for (let channel = 0; channel < 3; channel++) bentHere[channel] = Math.min(255, Math.max(0, grey + ((bentHere[channel] ?? 0) - grey) * vivid));
				}
				if (blurred) {
					// Frosted glass bends what it has blurred. The sharp picture would show as scratches where the bend folds it over.
					sampleAll(blurred, (fromX - nx * shift + 0.5) * (blurred.width / width) - 0.5, (fromY - ny * shift + 0.5) * (blurred.height / height) - 0.5, softHere, 0, 3);
					for (let channel = 0; channel < 3; channel++) bentHere[channel] = (softHere[channel] ?? 0) + ((bentHere[channel] ?? 0) - (softHere[channel] ?? 0)) * sharp;
				}
				sampleAll(lying, (x + 0.5) * RELIEF_SCALE - 0.5, (y + 0.5) * RELIEF_SCALE - 0.5, lyingHere, 0, 4);
				const lies = (lyingHere[3] ?? 0) / 255;
				// A sharp middle is the same picture as the edge, so the edge has to run into it without a second image.
				// Its own pixels take over only at the very end, which hides any difference in how the two were scaled.
				const join = settle + (smoothstep(0.85, 1, share) - settle) * sharp;
				for (let channel = 0; channel < 3; channel++) {
					const bent = bentHere[channel] ?? 0;
					const veiled = bent + ((tint[channel] ?? 0) - bent) * cover;
					const relieved = veiled + ((lyingHere[channel] ?? 0) - veiled) * lies;
					const glass = relieved + ((data[at + channel] ?? 0) - relieved) * join;
					const lit = glass + (255 - glass) * shine;
					const outside = around[origin + channel] ?? 0;
					data[at + channel] = outside + (lit - outside) * coverage;
				}
			}
		}
		paint.putImageData(tile, left, top);
	}
}

/** Four strips that hold every edge pixel, so that the flat middle is not read back at all. */
function edgeBands(panel: GlassPanel, bezel: number, density: number, width: number, height: number): [number, number, number, number][] {
	const reach = Math.ceil((Math.max(bezel, Math.min(panel.radius, panel.height / 2, panel.width / 2)) + OUTER_REACH + 1) * density);
	const left = Math.max(0, Math.floor((panel.x - OUTER_REACH) * density));
	const top = Math.max(0, Math.floor((panel.y - OUTER_REACH) * density));
	const right = Math.min(width, Math.ceil((panel.x + panel.width + OUTER_REACH) * density));
	const bottom = Math.min(height, Math.ceil((panel.y + panel.height + OUTER_REACH) * density));
	const innerTop = Math.min(top + reach, bottom);
	const innerBottom = Math.max(bottom - reach, innerTop);
	const innerLeft = Math.min(left + reach, right);
	const innerRight = Math.max(right - reach, innerLeft);
	const bands: [number, number, number, number][] = [
		[left, top, right, innerTop],
		[left, innerBottom, right, bottom],
		[left, innerTop, innerLeft, innerBottom],
		[innerRight, innerTop, right, innerBottom],
	];
	return bands.filter(([x0, y0, x1, y1]) => x1 > x0 && y1 > y0);
}

/** Bilinear lookup of the channels from `first` up to, but not including, `end`. */
function sampleAll({ data, width, height }: Pixels, x: number, y: number, into: Float32Array, first: number, end: number): void {
	const px = Math.min(width - 1.001, Math.max(0, x));
	const py = Math.min(height - 1.001, Math.max(0, y));
	const x0 = Math.floor(px);
	const y0 = Math.floor(py);
	const fx = px - x0;
	const fy = py - y0;
	const at = (y0 * width + x0) * 4;
	const below = at + width * 4;
	for (let channel = first; channel < end; channel++) {
		const upper = (data[at + channel] ?? 0) * (1 - fx) + (data[at + 4 + channel] ?? 0) * fx;
		const lower = (data[below + channel] ?? 0) * (1 - fx) + (data[below + 4 + channel] ?? 0) * fx;
		into[channel] = upper * (1 - fy) + lower * fy;
	}
}
