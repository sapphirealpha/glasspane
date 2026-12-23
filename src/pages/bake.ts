import { BLACK, WHITE, contrast, contrastWith, luminance, mix, rgbToHex, type Rgb } from '../style/color';
import { LIGHT, bendTable, edgeAt, glint, smoothstep, type LensShape } from './lens';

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
	dark: boolean;
	/** The theme's text on the glass must reach `ratio`. */
	text: Rgb;
	background: Rgb;
	ratio: number;
	/** What icons and checkboxes must reach. They have no shadow of their own, so with `halo` this is a limit of its own. */
	marks: number;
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
}

export interface CapsuleInk {
	/** The capsule shows the theme's background colour as its ink, because that suits the picture behind it better. */
	turned: boolean;
	/** Colour of the capsule's veil, which the shadow of its text takes over. */
	color: Rgb;
	/** How strong the shadow of its title has to be, 0 to 1. */
	halo: number;
}

export interface BakeResult {
	/** The veil of the page in use, which can be stronger than the one asked for. */
	veil: number;
	/** Colour of the veil. The shadow of the text takes it over. */
	color: Rgb;
	/** How strong the shadow of the text has to be on this picture: up to 1 for its first eight layers, up to 2 with the second eight. */
	halo: number;
	/** The same for headings, which need less of it. */
	haloLarge: number;
	/** Share of the veil's colour that icons and checkboxes need behind them, 0 to 1. */
	plate: number;
	/** One for every capsule, in the order of the panels. */
	capsules: CapsuleInk[];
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
const OUTER_REACH = 2;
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
/** Strength of the shadow of the text, in twentieths of one set of layers. Below the first it would not show as a shadow at all. */
const HALO_STEPS = 20;
const SOFTEST_HALO = 7;
const STRONGEST_HALO = HALO_STEPS * 2;
/** Large bold text reads at two thirds of the contrast that small text needs, but never below this. */
const LARGE_RATIO = 3;
/** The other ink has to save a capsule this much veil before it turns of its own accord. Where a neighbour has turned, it follows for less. */
const TURN_GAIN = 0.15;
/** Shades of a tint that are told apart on its way to black or white. */
const TINT_STEPS = 32;
/** On glass without a shadow of the text the veil alone carries the text, and a tint may take this much more of it than the picture's own colour needs. With any less, hardly a hint of the tint would be left. */
const TINT_ROOM = 0.1;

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
function soften(source: HTMLCanvasElement, blur: number, vivid: number): CanvasRenderingContext2D {
	const scale = softScale(blur);
	const width = Math.max(1, Math.round(source.width * scale));
	const height = Math.max(1, Math.round(source.height * scale));
	const radius = blur * scale;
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
	/** Share of the veil's colour that marks without a shadow need behind them, 0 to 1. */
	plate: number;
	/** Share of the relief that may stay, 0 to 1. Below 1 where text would not read with the whole of it on any veil, and where that would cost more than `RELIEF_COST`. */
	relief: number;
}

export interface PageVeil extends Veil {
	/** The colour in which the veil can be thinnest, which comes from the picture. It is the colour of the veil unless a tint takes its place. */
	natural: Rgb;
}

export interface CapsuleVeil extends Veil {
	/** The ink is the theme's background colour, and the veil comes from the other end of the scale. */
	turned: boolean;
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
}

/** What lies on the veil where text stands. */
export interface OnVeil extends Pick<VeilNeeds, 'lift' | 'dim'> {
	/** Share that the shadow of the text hides, in the colour of the veil. */
	cover: number;
}

/**
 * What text has behind it where the picture shows `picture`: the veil, what of
 * the relief lies on the glass there, and the shadow of the text itself.
 */
export function behindText(picture: Rgb, veil: Rgb, strength: number, { lift, dim, cover }: OnVeil, relief = 1): Rgb {
	return mix(veil, mix(WHITE, mix(BLACK, mix(veil, picture, strength), dim * relief), lift * relief), cover);
}

/** Share of the picture that a shadow of the given strength hides. Both sets of layers add up in a straight line, one after the other. */
export function haloCover(layers: LayerCover | undefined, strength: number): number {
	if (!layers) return 0;
	const [once, twice] = layers;
	return strength <= 1 ? once * strength : once + (twice - once) * Math.min(1, strength - 1);
}

/** What lies behind a panel, as far as the veil on it is concerned. */
export interface Behind {
	/** The colours that a check has to ask about. */
	colors: Rgb[];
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
export function coloursBehind({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>, boxes: readonly Pick<LensShape, 'x' | 'y' | 'width' | 'height'>[], cell: number): Behind {
	const colors: Rgb[] = [];
	const seen = new Uint8Array(32 ** 3);
	let [red, green, blue, count] = [0, 0, 0, 0];
	// Weights are whole numbers of sixteenths, so the running sums below stay free of rounding errors.
	const side = Math.max(16, Math.round(cell * 16));
	for (const box of boxes) {
		// Never less than a pixel, so that a panel beside the picture is judged by the part of it that is nearest.
		const left = Math.min(width - 1, Math.max(0, Math.floor(box.x)));
		const top = Math.min(height - 1, Math.max(0, Math.floor(box.y)));
		const across = Math.max(1, Math.min(width, Math.ceil(box.x + box.width)) - left);
		const down = Math.max(1, Math.min(height, Math.ceil(box.y + box.height)) - top);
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
				if (x * 16 + 16 < wide) continue;
				red += r * share;
				green += g * share;
				blue += b * share;
				count += 1;
				const [stepR, stepG, stepB] = [(r * share + 0.5) >> 3, (g * share + 0.5) >> 3, (b * share + 0.5) >> 3];
				const step = (stepR << 10) | (stepG << 5) | stepB;
				if (seen[step]) continue;
				seen[step] = 1;
				colors.push({ r: stepR * 8, g: stepG * 8, b: stepB * 8 }, { r: stepR * 8 + 7, g: stepG * 8 + 7, b: stepB * 8 + 7 });
			}
		}
	}
	return { colors, average: count === 0 ? BLACK : { r: red / count, g: green / count, b: blue / count } };
}

/** Puts a question to every colour. The one that said no last time is asked first, since it is likely to say no again. */
function asker(colors: readonly Rgb[]): (passes: (color: Rgb) => boolean) => boolean {
	let culprit = 0;
	return (passes) => {
		const first = colors[culprit];
		if (first && !passes(first)) return false;
		const failed = colors.findIndex((color, index) => index !== culprit && !passes(color));
		if (failed < 0) return true;
		culprit = failed;
		return false;
	};
}

/** The weakest veil from `from` upwards that passes, in whole percent. The search goes upwards because contrast can dip on the way to a coloured veil. */
function weakest(from: number, passes: (strength: number) => boolean): number {
	let percent = from * 100;
	while (percent < 100 && !passes(percent / 100)) percent = Math.min(100, Math.floor(percent + 1));
	return percent / 100;
}

/**
 * Colour and strength of the veil that keeps text readable in front of what lies
 * behind it, and how strong the shadow of the text has to be. The picture itself
 * is never changed. The shadow comes first, because it only touches what lies
 * right beside a letter; the veil rises where even the full shadow is not enough.
 */
export function veilFor(behind: Behind, needs: VeilNeeds): PageVeil {
	const { tint, text, dark, lift, dim, halo } = needs;
	const natural = suitedColor(behind.average, needs);
	const reads = contrastWith(text);
	const most = reads(natural);
	if (!tint) return { ...settle(behind, needs, natural, most), natural };
	// A colour that was asked for gives way before the glass does. As it is, most would leave text so little contrast
	// that only a solid veil could carry it. So it gets darker under light text and lighter under dark text, until the
	// veil can be about as thin as in the picture's own colour, with no more shadow than that takes or the first eight
	// layers. The softest shadow is asked about as well: where text reads on the picture as it is, a shadow in this
	// colour can make it worse. For the same reason text has to read on the colour alone, if it has a shadow: right
	// beside the strokes a letter has little else around it.
	const least = settle(behind, { ...needs, veil: roomFrom(needs) }, natural, most);
	const strength = tintLimit(needs, least.strength);
	const everywhere = asker(behind.colors);
	const reading = Math.min(needs.ratio, most) - 1e-9;
	const covers = [Math.max(1, least.halo), SOFTEST_HALO / HALO_STEPS].map((step) => haloCover(halo?.text, step));
	const passes = (shade: Rgb): boolean =>
		(!halo || reads(shade) >= reading) &&
		covers.some((cover) => everywhere((picture) => reads(behindText(picture, shade, strength, { lift, dim, cover }, least.relief)) >= reading));
	return { ...settle(behind, needs, closestTint(tint, dark ? BLACK : WHITE, passes), most), natural };
}

/** The same for a veil of a given colour. `most` is the contrast that text can have at best, whatever was asked for. */
function settle({ colors }: Behind, needs: VeilNeeds, color: Rgb, most: number): Veil {
	const shadowed = needs.halo !== null;
	if (needs.ratio === 0) return { color, strength: needs.veil, halo: shadowed ? 1 : 0, large: shadowed ? 1 : 0, plate: 0, relief: 1 };
	const contrastOf = contrastWith(needs.text);
	const [reading, marks] = [Math.min(needs.ratio, most) - 1e-9, Math.min(needs.marks, most) - 1e-9];
	const { lift, dim } = needs;
	const reached = (picture: Rgb, strength: number, cover: number, share: number): number =>
		contrastOf(behindText(picture, color, strength, { lift, dim, cover }, share));
	// Every colour counts, not only the darkest and the lightest: mixed with a coloured veil, one in between can come out worse.
	const everywhere = asker(colors);
	/** The shadow comes first and the veil second, for a given share of the relief. */
	const solve = (share: number): Pick<Veil, 'halo' | 'strength'> & { stands: boolean } => {
		const reads = (strength: number, halo: number): boolean => {
			const cover = haloCover(needs.halo?.text, halo);
			return everywhere((picture) => reached(picture, strength, cover, share) >= reading);
		};
		let step = shadowed ? SOFTEST_HALO : 0;
		while (shadowed && step < STRONGEST_HALO && !reads(needs.veil, step / HALO_STEPS)) step += 1;
		const halo = step / HALO_STEPS;
		const strength = weakest(needs.veil, (trial) => reads(trial, halo));
		// The search ends at the solid veil whether text reads there or not.
		return { halo, strength, stands: strength < 1 || reads(1, halo) };
	};
	// The relief is decoration. It gives way where text would not read with it even on the solid veil, and where keeping
	// it would cost the picture more than a few points of veil.
	let tenths = 10;
	let solved = solve(1);
	if (solved.strength > needs.veil || !solved.stands) {
		const allowed = solve(0).strength + RELIEF_COST;
		while (tenths > 0 && (!solved.stands || solved.strength > allowed)) {
			tenths -= 1;
			solved = solve(tenths / 10);
		}
	}
	const relief = tenths / 10;
	const { halo, strength } = solved;
	// Marks have no shadow. Without one for the text they are safe already, because they never need more than text does.
	const marked = (share: number): boolean =>
		everywhere((picture) => contrastOf(mix(color, behindText(picture, color, strength, { lift, dim, cover: 0 }, relief), share)) >= marks);
	let plate = 0;
	while (shadowed && plate < HALO_STEPS && !marked(plate / HALO_STEPS)) plate += 1;
	// A heading is large and bold. It reads at less contrast, and the same shadow is denser beside its thick strokes,
	// so it gets along with less of it than small text on the same veil.
	const heading = Math.min(needs.ratio, Math.max(LARGE_RATIO, needs.ratio / 1.5), most) - 1e-9;
	const headed = (cover: number): boolean => everywhere((picture) => reached(picture, strength, cover, relief) >= heading);
	let large = shadowed ? SOFTEST_HALO : 0;
	while (shadowed && large < STRONGEST_HALO && !headed(haloCover(needs.halo?.heading, large / HALO_STEPS))) large += 1;
	return { color, strength, halo, large: Math.min(halo, large / HALO_STEPS), plate: plate / HALO_STEPS, relief };
}

/**
 * The veil of a capsule. Its icons have no shadow, so the veil alone has to carry
 * them. A capsule over a part of the picture that the theme's ink does not suit
 * shows the other ink instead, the theme's background colour on a veil from the
 * other end of the scale, and stays clear that way.
 */
export function capsuleVeil({ colors, average }: Behind, needs: VeilNeeds, page: PageVeil, gain = TURN_GAIN): CapsuleVeil {
	const { tint, text, background, dark, ratio } = needs;
	// The veil of a capsule is fitted to a title with the first eight layers of the shadow in full. It has to carry
	// the icons anyway, so the title often needs far less shadow than that, which is found afterwards.
	const full = needs.halo ? 1 : 0;
	if (ratio === 0) return { color: page.color, strength: needs.veil, halo: full, large: full, plate: 0, relief: page.relief, turned: false };
	const everywhere = asker(colors);
	// A capsule is drawn without the relief of the page, so nothing of that lies under its title and icons.
	const under = (picture: Rgb, color: Rgb, strength: number, halo: number): Rgb =>
		behindText(picture, color, strength, { lift: 0, dim: 0, cover: haloCover(needs.halo?.text, halo) });
	/** An ink on the colour that suits it: how well it reads on any other, and what it has to reach. */
	const inkOn = (ink: Rgb, natural: Rgb): { natural: Rgb; reads: (color: Rgb) => number; reading: number; marks: number } => {
		const reads = contrastWith(ink);
		const most = reads(natural);
		return { natural, reads, reading: Math.min(ratio, most) - 1e-9, marks: Math.min(needs.marks, most) - 1e-9 };
	};
	type Ink = ReturnType<typeof inkOn>;
	const carries = ({ reads, reading, marks }: Ink, color: Rgb, strength: number): boolean =>
		everywhere((picture) => reads(under(picture, color, strength, full)) >= reading && reads(under(picture, color, strength, 0)) >= marks);
	const thinnest = (ink: Ink, color = ink.natural, from = needs.veil): number => weakest(from, (strength) => carries(ink, color, strength));
	// Which ink suits is a question about the picture, so it is settled in the picture's own colours. A tint has no
	// say in it. The other ink reads the theme the other way round.
	const own = inkOn(text, page.natural);
	const other = inkOn(background, suitedColor(average, { text: background, background: text, ratio, dark: !dark }));
	const [ownStrength, otherStrength] = [thinnest(own), thinnest(other)];
	const turned = otherStrength + gain <= ownStrength;
	const ink = turned ? other : own;
	let [color, strength] = [ink.natural, turned ? otherStrength : ownStrength];
	if (tint) {
		// The tint of the page where that will do, and otherwise as much of it as the veil has room for.
		const limit = tintLimit(needs, thinnest(ink, ink.natural, roomFrom(needs)));
		const passes = (shade: Rgb): boolean => (!needs.halo || ink.reads(shade) >= ink.reading) && carries(ink, shade, limit);
		color = closestTint(turned ? tint : page.color, dark === turned ? WHITE : BLACK, passes);
		strength = thinnest(ink, color);
	}
	let step = 0;
	while (step < HALO_STEPS * full && !everywhere((picture) => ink.reads(under(picture, color, strength, step / HALO_STEPS)) >= ink.reading)) step += 1;
	const halo = step / HALO_STEPS;
	return { color, strength, halo, large: halo, plate: 0, relief: page.relief, turned };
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

/** What lies behind these panels, in the picture as their middle shows it. That can be a smaller copy, with `perX` and `perY` pixels to one of CSS. */
function behindPanels(through: ImageData, panels: readonly GlassPanel[], perX: number, perY: number): Behind {
	const boxes = panels.map(({ x, y, width, height }) => ({ x: x * perX, y: y * perY, width: width * perX, height: height * perY }));
	return coloursBehind(through, boxes, PROBE_CELL * perX);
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
	if (passes(asked)) return asked;
	let [fails, works] = [0, TINT_STEPS];
	while (works - fails > 1) {
		const middle = Math.floor((fails + works) / 2);
		if (passes(mix(limit, asked, middle / TINT_STEPS))) works = middle;
		else fails = middle;
	}
	return mix(limit, asked, works / TINT_STEPS);
}

function trace(path: CanvasPath, shape: LensShape, inset: number, density: number): void {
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

/** `veiled` is the share of the edge after which the veil is whole. */
function edgeProfile(veil: number, travel: number, veiled: number): EdgeProfile {
	const position = (index: number): number => index / BEND_STEPS;
	const table = (read: (position: number, index: number) => number): Float32Array =>
		Float32Array.from({ length: BEND_STEPS + 1 }, (_, index) => read(position(index), index));
	const bends = bendTable(BEND_STEPS);
	return {
		shift: table((_, index) => (bends[index] ?? 0) * travel),
		settle: table((share) => smoothstep(0.08, 1, share)),
		// The veil thins out towards the edge, which is what makes the edge look like clear glass.
		cover: table((share) => veil * (0.72 + 0.28 * smoothstep(0.08, veiled, share))),
		glow: table((share) => (1 - share) ** 8 * 0.2),
	};
}

export function bakeGlass(target: HTMLCanvasElement, job: BakeJob): BakeResult {
	const { density, panels, finish, rough } = job;
	const { width, height } = job.picture;
	const result = sheet(width, height);
	// Pictures can have holes, and the page behind them is what shows there.
	result.fillStyle = rgbToHex(finish.background);
	result.fillRect(0, 0, width, height);
	result.drawImage(job.picture, 0, 0);
	const light = result.getImageData(0, 0, width, height);
	const vivid = vividFor(finish.blur);
	const soft = soften(result.canvas, finish.blur * density, vivid);
	const sharp = 1 - smoothstep(0, SOFT_FROM, finish.blur);
	const blurred = sharp < 1 ? soft.getImageData(0, 0, soft.canvas.width, soft.canvas.height) : null;
	// Without blur the middle of a panel shows the picture as it is.
	const through = blurred ?? light;
	const behind = (shapes: readonly GlassPanel[]): Behind => behindPanels(through, shapes, (through.width / width) * density, (through.height / height) * density);
	const needs = { ...finish, ...underText(reliefFor(finish), finish) };
	const [pages, capsules] = [panels.filter(({ capsule }) => !capsule), panels.filter(({ capsule }) => capsule)];
	// A layout without a page of its own is judged by all that there is.
	const page = veilFor(behind(pages.length > 0 ? pages : panels), needs);
	const inks = capsuleVeils(capsules.map((capsule) => behind([capsule])), needs, page);
	const veilOf = (panel: GlassPanel): Veil => inks[capsules.indexOf(panel)] ?? page;
	const relief = sheet(Math.ceil(width * RELIEF_SCALE), Math.ceil(height * RELIEF_SCALE));
	const kept = reliefFor(finish, page.relief);
	// A capsule is too thin for any of this: its relief would be two pixels of noise along its edge.
	for (const panel of panels) if (!panel.capsule) paintRelief(relief, panel, density * RELIEF_SCALE, finish.depth, kept);

	if (finish.shadow > 0) for (const panel of panels) paintShadow(result, panel, density, finish);
	const shaded = finish.shadow > 0 ? result.getImageData(0, 0, width, height) : light;
	for (const panel of panels) paintBody(result, soft.canvas, relief.canvas, panel, density, veilOf(panel), rough);
	const lying = relief.getImageData(0, 0, relief.canvas.width, relief.canvas.height);
	const edge = { light, blurred, shaded, lying, density, vivid, highlight: finish.highlight, dark: finish.dark, sharp };
	for (const panel of panels) paintEdge(result, panel, veilOf(panel), edge);

	target.width = width;
	target.height = height;
	target.getContext('2d')?.drawImage(result.canvas, 0, 0);
	return { veil: page.strength, color: page.color, halo: page.halo, haloLarge: page.large, plate: page.plate, capsules: inks.map(({ turned, color, halo }) => ({ turned, color, halo })) };
}

/** Leaves a black shape where the panel goes, which the body covers. The further the picture lies behind the glass, the further the shadow falls. */
function paintShadow(paint: CanvasRenderingContext2D, panel: GlassPanel, density: number, { shadow, depth }: GlassFinish): void {
	const drop = Math.min(16, panel.height * 0.1) * (0.75 + 0.85 * depth);
	paint.save();
	paint.shadowColor = `rgb(0 0 0 / ${shadow * 30}%)`;
	paint.shadowBlur = Math.min(60, panel.height * 0.35) * (0.85 + 0.5 * depth) * density;
	paint.shadowOffsetX = drop * 0.6 * depth * density;
	paint.shadowOffsetY = drop * density;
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
	if (sheen > 0) {
		const [left, top] = [panel.x * density, panel.y * density];
		const length = Math.hypot(panel.width, panel.height) * SHEEN_REACH * density;
		const reflection = paint.createLinearGradient(left, top, left - LIGHT.x * length, top - LIGHT.y * length);
		reflection.addColorStop(0, `rgb(255 255 255 / ${sheen * 100}%)`);
		reflection.addColorStop(0.45, `rgb(255 255 255 / ${sheen * 30}%)`);
		reflection.addColorStop(1, 'rgb(255 255 255 / 0%)');
		paint.fillStyle = reflection;
		paint.fillRect(0, 0, width, height);
	}
	paint.restore();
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

interface EdgePaint {
	/** The wallpaper alone, which the edge bends. */
	light: ImageData;
	/** The wallpaper as the middle shows it, blurred and at its own scale. Null where the middle is sharp. */
	blurred: ImageData | null;
	/** The wallpaper with the shadows, which shows right beside the edge. */
	shaded: ImageData;
	/** Shadows and reflections that lie on the glass, at `RELIEF_SCALE`. */
	lying: ImageData;
	density: number;
	vivid: number;
	highlight: number;
	dark: boolean;
	/** 1 where the flat part shows the picture without blur, so that the edge has to meet it line for line. 0 where it is soft enough for the edge to fade into it. */
	sharp: number;
}

/** Bends the picture in the outer band of a panel and lights its rim, pixel by pixel. */
function paintEdge(paint: CanvasRenderingContext2D, panel: GlassPanel, veil: Veil, { light, blurred, shaded, lying, density, vivid, highlight, dark, sharp }: EdgePaint): void {
	const { width, height, data: around } = shaded;
	const bezel = Math.max(1, Math.min(panel.bezel, panel.width / 2, panel.height / 2));
	// Text begins a little inside the panel, and the veil has to be whole by then, whether the edge keeps its own or fades into the middle.
	const profile = edgeProfile(veil.strength, panel.thickness * density, Math.min(1, TEXT_INSET / bezel));
	const tint = [veil.color.r, veil.color.g, veil.color.b] as const;
	const bentHere = new Float32Array(3);
	const lyingHere = new Float32Array(4);
	const softHere = new Float32Array(3);
	const outerLine = highlight * (dark ? 0.26 : 0.22);
	const lightSpan = Math.abs(LIGHT.x) + Math.abs(LIGHT.y);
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
				const { depth, nx, ny } = edgeAt(panel, (x + 0.5) / density, (y + 0.5) / density);
				if (depth >= bezel) continue;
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
				const facing = glint(nx, ny);
				// A straight edge faces the light the same way all along, but glass does not shine the same all along it:
				// the light gathers at the corner that faces it, fades along the edge and comes back at the far corner.
				const along = (((x + 0.5) / density - panel.x) / panel.width - 0.5) * 2 * LIGHT.x + (((y + 0.5) / density - panel.y) / panel.height - 0.5) * 2 * LIGHT.y;
				const sweep = 0.5 + 0.5 * Math.min(1, Math.abs(along) / lightSpan) ** 1.5;
				const line = depth < 3 ? Math.exp(-(((depth - 0.7) / 0.75) ** 2)) : 0;
				const shine = Math.min(1, (line * 0.95 + (profile.glow[step] ?? 0)) * facing * sweep * highlight * 1.25);
				const origin = (y * width + x) * 4;
				const fromX = centerX + (x - centerX) * shrink;
				const fromY = centerY + (y - centerY) * shrink;
				if (shift > FRINGE_FROM) {
					for (let channel = 0; channel < 3; channel++) {
						const travel = shift * (DISPERSION[channel] ?? 1);
						bentHere[channel] = sample(light, fromX - nx * travel, fromY - ny * travel, channel);
					}
				} else {
					sampleAll(light, fromX - nx * shift, fromY - ny * shift, bentHere, 3);
				}
				const grey = 0.2126 * (bentHere[0] ?? 0) + 0.7152 * (bentHere[1] ?? 0) + 0.0722 * (bentHere[2] ?? 0);
				// As vivid as the middle, which gets this from its filter.
				for (let channel = 0; channel < 3; channel++) bentHere[channel] = Math.min(255, Math.max(0, grey + ((bentHere[channel] ?? 0) - grey) * vivid));
				if (blurred) {
					// Frosted glass bends what it has blurred. The sharp picture would show as scratches where the bend folds it over.
					sampleAll(blurred, (fromX - nx * shift + 0.5) * (blurred.width / width) - 0.5, (fromY - ny * shift + 0.5) * (blurred.height / height) - 0.5, softHere, 3);
					for (let channel = 0; channel < 3; channel++) bentHere[channel] = (softHere[channel] ?? 0) + ((bentHere[channel] ?? 0) - (softHere[channel] ?? 0)) * sharp;
				}
				sampleAll(lying, (x + 0.5) * RELIEF_SCALE - 0.5, (y + 0.5) * RELIEF_SCALE - 0.5, lyingHere, 4);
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

/** Bilinear lookup of one channel. */
function sample({ data, width, height }: ImageData, x: number, y: number, channel: number): number {
	const px = Math.min(width - 1.001, Math.max(0, x));
	const py = Math.min(height - 1.001, Math.max(0, y));
	const x0 = Math.floor(px);
	const y0 = Math.floor(py);
	const fx = px - x0;
	const fy = py - y0;
	const at = (y0 * width + x0) * 4 + channel;
	const below = at + width * 4;
	const upper = (data[at] ?? 0) * (1 - fx) + (data[at + 4] ?? 0) * fx;
	const lower = (data[below] ?? 0) * (1 - fx) + (data[below + 4] ?? 0) * fx;
	return upper * (1 - fy) + lower * fy;
}

/** The same for the first `channels` channels at once. */
function sampleAll({ data, width, height }: ImageData, x: number, y: number, into: Float32Array, channels: number): void {
	const px = Math.min(width - 1.001, Math.max(0, x));
	const py = Math.min(height - 1.001, Math.max(0, y));
	const x0 = Math.floor(px);
	const y0 = Math.floor(py);
	const fx = px - x0;
	const fy = py - y0;
	const at = (y0 * width + x0) * 4;
	const below = at + width * 4;
	for (let channel = 0; channel < channels; channel++) {
		const upper = (data[at + channel] ?? 0) * (1 - fx) + (data[at + 4 + channel] ?? 0) * fx;
		const lower = (data[below + channel] ?? 0) * (1 - fx) + (data[below + 4 + channel] ?? 0) * fx;
		into[channel] = upper * (1 - fy) + lower * fy;
	}
}
