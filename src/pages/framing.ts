import type { PageFill, PageFit, PageGlass } from '../settings/model';
import { hexToRgb, mix, rgbToHex, type Rgb } from '../style/color';
import { sheet, soften } from './bake';
import { smoothstep } from './lens';
import { keepRecent } from './recent';

/**
 * Lays a picture of the user's own on a page of another shape. Either it covers
 * the page, and something of it is cut off, or all of it shows, and what is left
 * of the page is filled with something that goes with the picture.
 */

export type Framing = Pick<PageGlass, 'fit' | 'zoom' | 'focusX' | 'focusY' | 'fill' | 'fillColor'>;
export type Focus = Pick<Framing, 'focusX' | 'focusY'>;

export interface Size {
	width: number;
	height: number;
}

export interface Box extends Size {
	x: number;
	y: number;
}

/** What a wallpaper fills, and where in that the note lies. The two are the same unless it fills the window. */
export interface Place {
	frame: Size;
	note: Box;
}

const SIDES = ['left', 'right', 'top', 'bottom'] as const;
export type Side = (typeof SIDES)[number];

/** A gap thinner than this, px, comes from rounding. */
const LEAST_GAP = 0.5;
/** Room to move something, as a share of the page. With less it would look as if nothing moved. */
const LEAST_ROOM = 0.02;
/** Share of the picture that counts as its edge, */
const EDGE = 0.02;
/** and how much of an edge has to be there, or the picture is a figure without a background that could go on beside it. */
const SOLID = 0.6;
/** One edge may be missing from end to end when at least this much of the others is there: that is a margin, or a picture that fades out. */
const REST = 0.8;
/** Points along an edge at which its colors are taken. */
const EDGE_POINTS = 96;
/** What stands in front of the background comes into a picture from below. So at the upper end of its sides a color counts this many times as much as at the lower one. */
const TOP_HEAVY = 3;
/** From this share on, the color that most of the upper or the lower edge is close to is taken for the background there. */
const CLEAR = 0.5;
/** How far apart two colors may be, in the 255 levels of a channel, to count as alike: for the group that most of an edge belongs to, and for the middle of that group. */
const ALIKE = { group: 110, middle: 40 } as const;
/** A color of the user's own that is this close to the one of the picture goes with it, and from the second on it does not. */
const GOES_WITH = [30, 90] as const;
/**
 * Length of the sheet for everything in the filling that is blurred, px. That is so soft that this is enough. It is the
 * same for every page, so that a draft and the small view in the dialog have the colors of the finished drawing.
 */
const FILL_SIZE = 192;
/** Lengths as shares of the longer side of the page. How far the edge of the picture fades into what lies beside it, */
const SOFT_EDGE = { extend: 0.1, mirror: 0.09, color: 0.06 } as const;
/** but over no more than this share of the picture, and this many times the room that it leads into. */
const SOFT_SHARE = 0.3;
const SOFT_ROOM = 3;
/**
 * Beside an extended edge the picture goes on out of focus, turned over there so that the colors meet. Three sheets of
 * it lie on each other, and the further one reaches, the more blurred it is. Each is there in full up to `inside` the
 * picture, and gone where it `reach`es to. `lift` brings it that much of the way to what lies behind, see `towards`.
 */
const GLOW = [
	{ blur: 0.11, inside: 0.1, reach: 0.45, strength: 0.45, lift: 0.77 },
	{ blur: 0.065, inside: 0.1, reach: 0.22, strength: 0.6, lift: 0.67 },
	{ blur: 0.028, inside: 0.08, reach: 0.08, strength: 0.55, lift: 0.52 },
] as const;
/** Above and below, a picture goes on for no more than this share of its height, or the ground would come up in the sky. */
const GLOW_ABOVE = 0.35;
/** This many levels above the brightness of what lies behind it, a color gives way to that completely, as far as it is lifted. */
const BRIGHTER = 60;
/** The eye finds a straight line however soft it is. So both ends of this sway by as much, the picture only inwards, and by no more than this share of what it fades over. */
const SWAY = 0.04;
const SWAY_SHARE = 0.4;
/** The colors further away are blurred this much along the edge, or every bright spot on it would become a stripe across the page. */
const FAR_BLUR = 0.09;
/**
 * How far the colors along an edge go back and forth, in the 255 levels of a channel, without the finest detail and
 * without gradients. Up to the first of these it is a background, and from the second on something stands in front of it.
 */
const RESTLESS = [20, 80] as const;
const DETAIL = 0.04;
/** Up to this many levels from one point of an edge to the next are a gradient, like that of a sky towards the horizon. */
const GENTLE = 3;
/** What goes on beside a figure can come from the other side of the picture. It is taken for the background there too when it is this close to the color above the picture, */
const SAME = [30, 60] as const;
/** or when it shows on this share of the upper half of the edge itself. */
const SEEN = [0.04, 0.12] as const;
/** Up to this much room, as a share of the longer side of the page, an edge goes on as it is. A bar that short cannot be seen, but a thin line of background beside dark hair can. */
const ROOMY = [0.01, 0.05] as const;
const MIRROR_BLUR = 0.065;
/** Share of the picture that is turned over at its side. Above and below it is a small one, or the ground would come up in the sky. */
const TURNED = { beside: 1, above: 0.25 } as const;
const RAMP_STEPS = 8;
/** Pixels of the mask for a swaying edge on the way from nothing to all. */
const MASK_STEPS = 24;
/** Side of the tile of grain, px, and how strong the grain is at most, in the 255 levels of a channel. */
const GRAIN_TILE = 128;
const GRAIN = 3;
/** Copies of one picture that are kept: a small one for all that is blurred, one for the view in the dialog, and those for a draft and a finished page. */
const KEPT_COPIES = 4;
/** Length of the small one, px. */
const SMALL_COPY = 256;
/** A copy of a picture that is enlarged beyond this many pages would take too much memory. */
const LARGEST_COPY = 2;

/** One from a file, or a copy of it at another size. */
type Picture = HTMLImageElement | HTMLCanvasElement;

export function sizeOf(picture: Picture): Size {
	return 'naturalWidth' in picture ? { width: picture.naturalWidth, height: picture.naturalHeight } : { width: picture.width, height: picture.height };
}

/**
 * Where the picture lies on the page. The focus is that of `background-position`:
 * at 0 the left edges of both lie on each other, at 100 the right ones, whichever
 * of the two is wider.
 */
export function placePicture(picture: Size, page: Size, { fit, zoom, focusX, focusY }: Omit<Framing, 'fill' | 'fillColor'>): Box {
	const [across, down] = [page.width / picture.width, page.height / picture.height];
	const scale = ((fit === 'cover' ? Math.max(across, down) : Math.min(across, down)) * zoom) / 100;
	const [width, height] = [picture.width * scale, picture.height * scale];
	return { x: ((page.width - width) * focusX) / 100, y: ((page.height - height) * focusY) / 100, width, height };
}

/** The sides of the page that the picture does not reach. */
export function openSides({ x, y, width, height }: Box, page: Size): Side[] {
	const gaps: [Side, number][] = [
		['left', x],
		['right', page.width - x - width],
		['top', y],
		['bottom', page.height - y - height],
	];
	return gaps.filter(([, gap]) => gap >= LEAST_GAP).map(([side]) => side);
}

/** The same place in whole pixels. A picture that reaches an end of the page still does, and its size does not change on the way across. */
export function inWholePixels({ x, y, width, height }: Box, page: Size): Box {
	const span = (at: number, length: number, end: number): [number, number] => {
		const whole = Math.max(1, Math.round(length));
		const room = end - length;
		return [Math.round(at + (length - whole) * (room === 0 ? 0 : at / room)), whole];
	};
	const [[left, across], [top, down]] = [span(x, width, page.width), span(y, height, page.height)];
	return { x: left, y: top, width: across, height: down };
}

/** The place of a page that has a wallpaper to itself. */
export function alone(page: Size): Place {
	return { frame: page, note: { x: 0, y: 0, ...page } };
}

/** Lengths on one axis: of the picture, of what the wallpaper fills, and of the note, which begins `at` a point of that. */
interface Axis {
	picture: number;
	frame: number;
	at: number;
	note: number;
}

function axisOf(picture: Size, { frame, note }: Place, length: 'width' | 'height'): Axis {
	return { picture: picture[length], frame: frame[length], at: note[length === 'width' ? 'x' : 'y'], note: note[length] };
}

/** Where a picture lies on the note: 0 at its beginning, 1 at its end. One that has no room there is where it starts, which is the end. */
function shareAt(focus: number, { picture, frame, at, note }: Axis): number {
	const room = note - picture;
	return Math.abs(room) < LEAST_GAP ? 1 : (((frame - picture) * focus) / 100 - at) / room;
}

/** The focus that takes a picture to such a place, as far as it goes there. */
function focusAt(share: number, { picture, frame, at, note }: Axis): number {
	const room = frame - picture;
	return Math.abs(room) < LEAST_GAP ? 50 : inTenths(((at + share * (note - picture)) / room) * 100);
}

/** A tenth of a percent is less than a pixel of the small view that a picture is dragged in. */
function inTenths(focus: number): number {
	return Math.round(Math.min(100, Math.max(0, focus)) * 10) / 10;
}

/**
 * Where a picture lies until someone moves it. One that shows whole goes to the end
 * of the note and leaves the calm part to the text, which begins at the other end. Of
 * a portrait that is cut off the upper part shows, because that is where faces are.
 */
export function firstFocus(picture: Size, place: Place, fit: PageFit): Focus {
	const box = placePicture(picture, place.frame, { fit, zoom: 100, focusX: 50, focusY: 50 });
	if (fit === 'contain') return { focusX: focusAt(1, axisOf(box, place, 'width')), focusY: focusAt(1, axisOf(box, place, 'height')) };
	return { focusX: 50, focusY: picture.height > picture.width && box.height - place.frame.height >= LEAST_GAP ? 25 : 50 };
}

/**
 * The focus with which a picture that shows whole stays where it is on the note when the wallpaper begins or ceases to
 * fill the window. Of one that covers everything the same part goes on showing.
 */
export function carryFocus(picture: Size, framing: Omit<Framing, 'fill' | 'fillColor'>, from: Place, to: Place): Focus {
	const { fit, focusX, focusY } = framing;
	if (fit === 'cover') return { focusX, focusY };
	const [before, after] = [placePicture(picture, from.frame, framing), placePicture(picture, to.frame, framing)];
	const carried = (focus: number, length: 'width' | 'height'): number => focusAt(shareAt(focus, axisOf(before, from, length)), axisOf(after, to, length));
	return { focusX: carried(focusX, 'width'), focusY: carried(focusY, 'height') };
}

/** Whether there is room to move the picture, or the page over it. */
export function canMove(picture: Size, page: Size, framing: Omit<Framing, 'fill' | 'fillColor'>): boolean {
	const { width, height } = placePicture(picture, page, framing);
	return Math.abs(page.width - width) > page.width * LEAST_ROOM || Math.abs(page.height - height) > page.height * LEAST_ROOM;
}

/**
 * The focus after a drag of this length, in the units of `picture` and `page`. What
 * follows the pointer is the page over a picture that covers it, and otherwise the
 * picture, also where it has become larger than the page.
 */
export function dragFocus(picture: Size, page: Size, fit: PageFit, { focusX, focusY }: Focus, byX: number, byY: number): Focus {
	const moved = (focus: number, whole: number, part: number, by: number): number => {
		const room = whole - part;
		// Nobody would see it move, but once the picture is enlarged it would lie at one of its ends.
		if (Math.abs(room) <= whole * LEAST_ROOM) return focus;
		return inTenths(focus + (by / (fit === 'cover' ? -room : room)) * 100);
	};
	return { focusX: moved(focusX, page.width, picture.width, byX), focusY: moved(focusY, page.height, picture.height, byY) };
}

/**
 * The focus after a change of the way of showing: where the picture lay when that way
 * was left, if it was in use before, and otherwise its start on every axis on which
 * nobody has moved it. `from` and `to` are the starts of the two ways.
 */
export function switchFocus(now: Focus, from: Focus, to: Focus, left: Focus | null): Focus {
	if (left) return left;
	return { focusX: now.focusX === from.focusX ? to.focusX : now.focusX, focusY: now.focusY === from.focusY ? to.focusY : now.focusY };
}

function distance(one: Rgb, other: Rgb): number {
	return Math.hypot(one.r - other.r, one.g - other.g, one.b - other.b);
}

/** A color, and how much it counts. */
export interface Sample {
	color: Rgb;
	weight: number;
}

/** How much each of these counts for a color: less the further it is from it, and nothing from this distance on. */
function closeness(samples: readonly Sample[], to: Rgb, reach: number): number[] {
	return samples.map(({ color, weight }) => weight * Math.max(0, 1 - distance(to, color) / reach));
}

function sum(values: readonly number[]): number {
	return values.reduce((total, value) => total + value, 0);
}

/** The color that most of these are close to. A mean, or the middle value of each channel, can be one that none of them has. */
export function commonColor(samples: readonly Sample[]): Rgb | null {
	let [best, most]: [Rgb | null, number] = [null, 0];
	for (const { color } of samples) {
		const company = sum(closeness(samples, color, ALIKE.group));
		if (company > most) [best, most] = [color, company];
	}
	for (let round = 0; best && round < 4; round++) {
		const shares = closeness(samples, best, ALIKE.middle);
		const mean = (channel: keyof Rgb): number => sum(samples.map(({ color }, index) => color[channel] * (shares[index] ?? 0))) / sum(shares);
		best = { r: mean('r'), g: mean('g'), b: mean('b') };
	}
	return best;
}

/** The colors along one side of a picture, from the top or from the left. Null in holes. */
type Edge = readonly (Rgb | null)[];

/**
 * The solid colors that go with the sides of a picture. Left and right have the same
 * one, or the page would fall into three parts. Above and below each has its own: one
 * is the sky and the other the ground. Null for a figure that was cut out: what it has
 * at an edge is a part of the figure and no background.
 */
export function colorsBeside(edges: Record<Side, Edge>): Record<Side, Rgb> | null {
	const seen = (edge: Edge, weightAt = (_: number): number => 1): Sample[] => edge.flatMap((color, index) => (color ? [{ color, weight: weightAt(index / edge.length) }] : []));
	const [least = 0, next = 0] = SIDES.map((side) => seen(edges[side]).length / edges[side].length).sort((one, other) => one - other);
	if (least < SOLID && (least > 0 || next < REST)) return null;
	const topHeavy = (share: number): number => 1 - (1 - 1 / TOP_HEAVY) * share;
	const beside = commonColor([...seen(edges.left, topHeavy), ...seen(edges.right, topHeavy)]);
	const colorOf = (side: 'top' | 'bottom'): Rgb | null => {
		const own = seen(edges[side]);
		const color = commonColor(own);
		if (color && sum(closeness(own, color, ALIKE.group)) >= own.length * CLEAR) return color;
		// Hair or a tree reaches this edge and no color has most of it, or there is nothing there. Then the background is what shows in the corners.
		const corner = (edge: Edge): Sample[] => {
			const quarter = Math.ceil(edge.length / 4);
			return seen(side === 'top' ? edge.slice(0, quarter) : edge.slice(-quarter));
		};
		return commonColor([...own, ...corner(edges.left), ...corner(edges.right)]);
	};
	const [top, bottom] = [colorOf('top'), colorOf('bottom')];
	return beside && top && bottom && { left: beside, right: beside, top, bottom };
}

/** Blurs the colors along an edge, by a share of its length. At the ends the last color goes on. */
export function smoothAlong(colors: readonly Rgb[], blur: number): Rgb[] {
	const spread = Math.max(blur * colors.length, 1e-3);
	const reach = Math.ceil(spread * 3);
	return colors.map((own, at) => {
		const total = { r: 0, g: 0, b: 0 };
		let weights = 0;
		for (let step = -reach; step <= reach; step++) {
			const { r, g, b } = colors[Math.min(colors.length - 1, Math.max(0, at + step))] ?? own;
			const weight = Math.exp(-((step / spread) ** 2) / 2);
			total.r += r * weight;
			total.g += g * weight;
			total.b += b * weight;
			weights += weight;
		}
		return { r: total.r / weights, g: total.g / weights, b: total.b / weights };
	});
}

/**
 * How far the colors along an edge go back and forth, apart from gradients. On the left
 * and on the right a picture can have a horizon, so the largest step does not count
 * there. Above and below there is no reason for such a step in a background.
 */
export function restlessness(edge: readonly Rgb[], hasHorizon: boolean): number {
	const soft = smoothAlong(edge, DETAIL);
	let [way, step, largest] = [0, 0, 0];
	soft.forEach((color, index) => {
		const steep = Math.max(0, distance(color, soft[index - 1] ?? color) - GENTLE);
		step = steep > 0 ? step + steep : 0;
		largest = Math.max(largest, step);
		way += steep;
	});
	return hasHorizon ? way - largest : way;
}

/**
 * How sure it is, from 0 to 1, that this color lies behind what stands at the left or at
 * the right edge of a picture: the picture has it above, or it shows in the upper half of
 * that edge. Otherwise a wall or a person at one side would color the sky at the other.
 */
function liesBehind(color: Rgb, edge: readonly Rgb[], above: Rgb): number {
	const upper = edge.slice(0, Math.ceil(edge.length / 2));
	const seen = upper.filter((own) => distance(own, color) < SAME[0]).length / upper.length;
	return Math.max(1 - smoothstep(...SAME, distance(color, above)), smoothstep(...SEEN, seen));
}

/**
 * The colors that go on beside a picture, at the points of each of its sides. They are
 * those of its edge, unless something that stands in front of the background reaches
 * that edge: hair or a hand would become bars across the page. Then it is what lies
 * behind. On the left and on the right that is a mixture of what both have at the same
 * height, in which the one that is more like the solid color has the greater weight.
 * Above and below it is the solid color.
 */
export function beyondEdges(edges: Record<Side, readonly Rgb[]>, colors: Record<Side, Rgb>): Record<Side, Rgb[]> {
	const behind = edges.left.map((left, index) => {
		const right = edges.right[index] ?? left;
		const [one, other] = [distance(left, colors.left) ** 2 + 1, distance(right, colors.left) ** 2 + 1];
		return mix(left, right, other / (one + other));
	});
	const goOn = (side: Side): Rgb[] => {
		const inFront = smoothstep(...RESTLESS, restlessness(edges[side], isUpright(side)));
		const share = isUpright(side) ? inFront * liesBehind(colors[side], edges[side], colors.top) : inFront;
		return edges[side].map((own, index) => mix((isUpright(side) && behind[index]) || colors[side], own, share));
	};
	return { left: goOn('left'), right: goOn('right'), top: goOn('top'), bottom: goOn('bottom') };
}

/** A line that sways gently between -1 and 1 and does not repeat itself on a page. `at` is a share of its longer side. */
export function sway(at: number): number {
	return Math.sin(at * 13.7 + 0.6) * 0.5 + Math.sin(at * 29.3 + 2.1) * 0.32 + Math.sin(at * 53.9 + 4.4) * 0.18;
}

/** How well a color of the user's own goes with the one that the picture has there, from 0 to 1. */
export function kinship(own: Rgb, color: Rgb): number {
	return 1 - smoothstep(...GOES_WITH, distance(own, color));
}

/** How far the picture fades towards a side with this much room, when it is `length` long that way. */
export function fadeLength(fill: PageFill, page: Size, length: number, room: number): number {
	return Math.min(SOFT_EDGE[fill] * Math.max(page.width, page.height), length * SOFT_SHARE, room * SOFT_ROOM);
}

/** Where the picture ends on this side, which way leads away from it, how long it is that way, and how much room is left there. */
function edgeOf(side: Side, { x, y, width, height }: Box, page: Size): { at: number; away: -1 | 1; length: number; room: number } {
	switch (side) {
		case 'left':
			return { at: x, away: -1, length: width, room: x };
		case 'right':
			return { at: x + width, away: 1, length: width, room: page.width - x - width };
		case 'top':
			return { at: y, away: -1, length: height, room: y };
		case 'bottom':
			return { at: y + height, away: 1, length: height, room: page.height - y - height };
	}
}

function isUpright(side: Side): boolean {
	return side === 'left' || side === 'right';
}

/** The open part of the page on this side, and one pixel of the picture, so that no line stays open between the two. */
function roomBeside(side: Side, box: Box, page: Size): Box {
	const { at, away } = edgeOf(side, box, page);
	const [from, to] = away < 0 ? [0, at + 1] : [at - 1, isUpright(side) ? page.width : page.height];
	return isUpright(side) ? { x: from, y: box.y, width: to - from, height: box.height } : { x: box.x, y: from, width: box.width, height: to - from };
}

/** Leaves nothing of a sheet at `from` and beyond, and all of it from `to` on. */
function fade(paint: CanvasRenderingContext2D, side: Side, from: number, to: number): void {
	const ramp = isUpright(side) ? paint.createLinearGradient(from, 0, to, 0) : paint.createLinearGradient(0, from, 0, to);
	for (let step = 0; step <= RAMP_STEPS; step++) ramp.addColorStop(step / RAMP_STEPS, `rgb(0 0 0 / ${smoothstep(0, RAMP_STEPS, step)})`);
	paint.save();
	paint.globalCompositeOperation = 'destination-in';
	paint.fillStyle = ramp;
	paint.fillRect(0, 0, paint.canvas.width, paint.canvas.height);
	paint.restore();
}

/** The same, but the picture ends along a line that sways. Up to `back` px of it give way, on top of the `soft` ones that it fades over. */
function fadeSwaying(paint: CanvasRenderingContext2D, side: Side, from: number, inwards: -1 | 1, soft: number, back: number, longer: number): void {
	const { width, height } = paint.canvas;
	// A small mask will do, as long as it has enough pixels for the way from nothing to all.
	const small = Math.min(1, MASK_STEPS / soft);
	const mask = sheet(width * small, height * small);
	const [across, down] = [width / mask.canvas.width, height / mask.canvas.height];
	const pixels = mask.createImageData(mask.canvas.width, mask.canvas.height);
	const [lines, steps] = isUpright(side) ? [pixels.height, pixels.width] : [pixels.width, pixels.height];
	const [perLine, perStep] = isUpright(side) ? [down, across] : [across, down];
	for (let line = 0; line < lines; line++) {
		const given = Math.max(0, sway(((line + 0.5) * perLine) / longer)) * back;
		for (let step = 0; step < steps; step++) {
			const inside = ((step + 0.5) * perStep - from) * inwards - given;
			const at = isUpright(side) ? line * steps + step : step * lines + line;
			pixels.data[at * 4 + 3] = 255 * smoothstep(0, soft, inside);
		}
	}
	mask.putImageData(pixels, 0, 0);
	paint.save();
	paint.globalCompositeOperation = 'destination-in';
	paint.imageSmoothingQuality = 'high';
	paint.drawImage(mask.canvas, 0, 0, width, height);
	paint.restore();
}

/** This share of a picture along one of its sides, in its own pixels. */
function partAt(side: Side, { width, height }: Size, share: number): Box {
	const part = isUpright(side) ? { width: width * share, height } : { width, height: height * share };
	return { x: side === 'right' ? width - part.width : 0, y: side === 'bottom' ? height - part.height : 0, ...part };
}

/** Draws a part of a picture. All of it is drawn and the rest cut away, because an SVG without a size of its own says it has one that its parts do not go by. */
function drawPart(paint: CanvasRenderingContext2D, image: Picture, part: Box, target: Box): void {
	const [across, down] = [target.width / part.width, target.height / part.height];
	const { width, height } = sizeOf(image);
	paint.save();
	paint.beginPath();
	paint.rect(target.x, target.y, target.width, target.height);
	paint.clip();
	paint.drawImage(image, target.x - part.x * across, target.y - part.y * down, width * across, height * down);
	paint.restore();
}

function edgeColors(image: HTMLImageElement, side: Side): Edge {
	const paint = isUpright(side) ? sheet(1, EDGE_POINTS) : sheet(EDGE_POINTS, 1);
	const { width, height } = paint.canvas;
	paint.imageSmoothingQuality = 'high';
	drawPart(paint, image, partAt(side, sizeOf(image), EDGE), { x: 0, y: 0, width, height });
	const { data } = paint.getImageData(0, 0, width, height);
	return Array.from({ length: EDGE_POINTS }, (_, index) => {
		const [r = 0, g = 0, b = 0, alpha = 0] = data.subarray(index * 4, index * 4 + 4);
		return alpha < 128 ? null : { r, g, b };
	});
}

/** Copies of a picture, the one used last at the end. */
const copies = new WeakMap<HTMLImageElement, Map<string, HTMLCanvasElement>>();

/**
 * The picture at this size. A drawing needs it several times, and while something is
 * dragged the same few sizes come back for every step. With a photo that saves a tenth
 * of the time at most. An SVG with many shapes would be drawn anew each time, and there it
 * is half of it.
 */
function copyOf(image: HTMLImageElement, { width, height }: Size): HTMLCanvasElement {
	const known = copies.get(image) ?? new Map<string, HTMLCanvasElement>();
	copies.set(image, known);
	const key = `${width} ${height}`;
	let copy = known.get(key);
	if (!copy) {
		const paint = sheet(width, height);
		paint.imageSmoothingQuality = 'high';
		paint.drawImage(image, 0, 0, width, height);
		copy = paint.canvas;
	}
	keepRecent(known, key, copy, KEPT_COPIES);
	return copy;
}

/** What a picture has at its sides, and what goes on there when it does not fill the page. */
interface Background {
	/** The solid color for each side. */
	colors: Record<Side, Rgb>;
	/** The colors along each side, without holes, */
	edges: Record<Side, readonly Rgb[]>;
	/** and those that go on beside it. */
	beyond: Record<Side, readonly Rgb[]>;
}

/** Looking for it takes a few milliseconds, and it is the same wherever the picture lies. */
const backgrounds = new WeakMap<HTMLImageElement, Background | null>();

/** Null for a picture without a background of its own. */
function backgroundOf(image: HTMLImageElement): Background | null {
	const known = backgrounds.get(image);
	if (known !== undefined) return known;
	const seen = { left: edgeColors(image, 'left'), right: edgeColors(image, 'right'), top: edgeColors(image, 'top'), bottom: edgeColors(image, 'bottom') };
	const colors = colorsBeside(seen);
	let found: Background | null = null;
	if (colors) {
		const whole = (side: Side): Rgb[] => seen[side].map((color) => color ?? colors[side]);
		const edges = { left: whole('left'), right: whole('right'), top: whole('top'), bottom: whole('bottom') };
		found = { colors, edges, beyond: beyondEdges(edges, colors) };
	}
	backgrounds.set(image, found);
	return found;
}

/**
 * The color that the filling takes from the picture, at the side with more room. Asked
 * of the picture before it is enlarged, so that the answer stays the same when it
 * covers the page: this is the color that comes back with the room.
 */
export function fillingColor(image: HTMLImageElement, page: Size, framing: Framing): Rgb | null {
	const box = placePicture(sizeOf(image), page, { ...framing, zoom: 100 });
	const roomAt = (side: Side): number => edgeOf(side, box, page).room;
	const [side] = [...SIDES].sort((one, other) => roomAt(other) - roomAt(one));
	return (side && backgroundOf(image)?.colors[side]) ?? null;
}

/** Turns what is drawn from here on over at this line, which is where the picture ends on this side. */
function turnAt(paint: CanvasRenderingContext2D, side: Side, at: number): void {
	if (isUpright(side)) {
		paint.translate(at * 2, 0);
		paint.scale(-1, 1);
	} else {
		paint.translate(0, at * 2);
		paint.scale(1, -1);
	}
}

/** Turns the picture over at this side, as large as it is. */
function reflect(paint: CanvasRenderingContext2D, image: Picture, side: Side, box: Box, page: Size): void {
	paint.save();
	turnAt(paint, side, edgeOf(side, box, page).at);
	paint.drawImage(image, box.x, box.y, box.width, box.height);
	paint.restore();
}

/** Turns the picture over at this side, or the part of it that lies there, and draws that out to the end of the page. */
function turnOver(paint: CanvasRenderingContext2D, image: Picture, side: Side, box: Box, page: Size): void {
	const { at, length, room } = edgeOf(side, box, page);
	const target = roomBeside(side, box, page);
	const share = Math.min(isUpright(side) ? TURNED.beside : TURNED.above, room / length);
	paint.save();
	turnAt(paint, side, at);
	if (isUpright(side)) target.x = at * 2 - target.x - target.width;
	else target.y = at * 2 - target.y - target.height;
	drawPart(paint, image, partAt(side, sizeOf(image), share), target);
	paint.restore();
}

/** This shape in whole pixels, with a longer side of so many. */
function fitting({ width, height }: Size, longer: number): Size {
	const scale = longer / Math.max(width, height);
	return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The picture and what lies beside it, on a small sheet that is blurred and stretched over the page afterwards. */
function smallGround(image: HTMLImageElement, box: Box, page: Size, sides: readonly Side[], draw: typeof turnOver): HTMLCanvasElement {
	const { width, height } = fitting(page, FILL_SIZE);
	const base = sheet(width, height);
	const copy = copyOf(image, fitting(sizeOf(image), SMALL_COPY));
	base.scale(width / page.width, height / page.height);
	base.drawImage(copy, box.x, box.y, box.width, box.height);
	for (const side of sides) draw(base, copy, side, box, page);
	return base.canvas;
}

/** Copies of a sheet at its own size, one below the other, each blurred by a share of its length. */
function outOfFocus(ground: HTMLCanvasElement, blurs: readonly number[]): CanvasRenderingContext2D {
	const { width, height } = ground;
	const result = sheet(width, height * blurs.length);
	result.imageSmoothingQuality = 'high';
	blurs.forEach((blur, index) => result.drawImage(soften(ground, blur * FILL_SIZE, 1).canvas, 0, index * height, width, height));
	return result;
}

/** The last surroundings of a picture. The page and the small view in the dialog show the same ones at different sizes, and so do a draft and what follows it. */
const surroundings = new WeakMap<HTMLImageElement, { key: string; drawn: HTMLCanvasElement }>();

/** What goes on beside and under the picture, on a small sheet for all of the page. */
function surroundingsOf(image: HTMLImageElement, page: Size, framing: Framing, sides: readonly Side[], background: Background): HTMLCanvasElement {
	const { fit, zoom, focusX, focusY } = framing;
	const small = fitting(page, FILL_SIZE);
	// A gap of one pixel on the page can be none in the small view, which then has a side less.
	const key = [small.width, small.height, fit, zoom, focusX, focusY, ...sides].join(' ');
	const known = surroundings.get(image);
	const drawn = known?.key === key ? known.drawn : goOn(image, placePicture(sizeOf(image), small, framing), small, sides, background);
	surroundings.set(image, { key, drawn });
	return drawn;
}

/**
 * Lets the background of the picture go on at its open sides. On top of that the picture
 * itself goes on for a while, more and more out of focus, so that a figure that is cut
 * off there dissolves instead of ending at a line, and a horizon runs through.
 */
function goOn(image: HTMLImageElement, box: Box, page: Size, sides: readonly Side[], { edges, beyond }: Background): HTMLCanvasElement {
	const { width, height } = page;
	const longer = Math.max(width, height);
	// Only one pair of sides can be open, because the picture reaches either both the others or all four.
	const upright = sides.every(isUpright);
	const [across, along] = upright ? [width, height] : [height, width];
	const [start, span] = upright ? [box.y, box.height] : [box.x, box.width];
	const furthest = upright ? Infinity : box.height * GLOW_ABOVE;
	const lanes = sides.map((side) => {
		const { at, away, length, room } = edgeOf(side, box, page);
		const borrowed = smoothstep(...ROOMY, room / longer);
		const far = smoothAlong(beyond[side].map((color, index) => mix(color, edges[side][index] ?? color, borrowed)), (FAR_BLUR * longer) / span);
		return {
			distances: Float32Array.from({ length: across }, (_, step) => (step + 0.5 - at) * away),
			// Two open sides go over into each other under the picture. One that is not solid everywhere would show a line where they met.
			weights: Float32Array.from({ length: across }, (_, step) => (sides.length > 1 ? smoothstep(-length, 0, (step + 0.5 - at) * away) : 1)),
			colors: Array.from({ length: along }, (_, line) => colorAt(far, (line + 0.5 - start) / span)),
		};
	});
	// Where it cannot reach far it sways less, or there would be nothing of it in places.
	const swing = Math.min(SWAY * longer, furthest / 3);
	const swaying = Float32Array.from({ length: along }, (_, line) => sway((line + 0.5) / longer) * swing);
	const { data: blurred } = outOfFocus(smallGround(image, box, page, sides, reflect), GLOW.map(({ blur }) => blur)).getImageData(0, 0, width, height * GLOW.length);
	const sheets = GLOW.map(({ inside, reach, strength, lift }, layer) => ({ from: -inside * longer, to: Math.min(reach * longer, furthest), strength, lift, first: layer * width * height * 4 }));
	const result = sheet(width, height);
	const pixels = result.createImageData(width, height);
	// What follows is done for every pixel of the small sheet. So the bytes are asked of the browser once, and two colors are used again and again instead of new ones each time.
	const { data } = pixels;
	const [ground, glow] = [{ r: 0, g: 0, b: 0 }, { r: 0, g: 0, b: 0 }];
	for (let line = 0; line < along; line++) {
		const swayed = swaying[line] ?? 0;
		for (let step = 0; step < across; step++) {
			const pixel = (upright ? line * width + step : step * width + line) * 4;
			let r = 0;
			let g = 0;
			let b = 0;
			for (const { weights, colors } of lanes) {
				const weight = weights[step] ?? 0;
				const color = colors[line];
				if (!color) continue;
				r += color.r * weight;
				g += color.g * weight;
				b += color.b * weight;
			}
			ground.r = r;
			ground.g = g;
			ground.b = b;
			for (const { from, to, strength, lift, first } of sheets) {
				let share = 0;
				for (const { weights, distances } of lanes) share += (weights[step] ?? 0) * (1 - smoothstep(from, to, (distances[step] ?? 0) + swayed));
				if (share === 0) continue;
				const at = first + pixel;
				glow.r = blurred[at] ?? 0;
				glow.g = blurred[at + 1] ?? 0;
				glow.b = blurred[at + 2] ?? 0;
				towards(glow, ground, lift, glow);
				const cover = ((blurred[at + 3] ?? 0) / 255) * share * strength;
				r += (glow.r - r) * cover;
				g += (glow.g - g) * cover;
				b += (glow.b - b) * cover;
			}
			data[pixel] = r;
			data[pixel + 1] = g;
			data[pixel + 2] = b;
			data[pixel + 3] = 255;
		}
	}
	result.putImageData(pixels, 0, 0);
	return result.canvas;
}

/** The color at a share of the way along an edge. Beyond its ends the last one goes on. */
function colorAt(colors: readonly Rgb[], share: number): Rgb {
	const at = Math.min(colors.length - 1, Math.max(0, share * colors.length - 0.5));
	const [before, after] = [colors[Math.floor(at)], colors[Math.ceil(at)]];
	return before && after ? mix(after, before, at % 1) : { r: 0, g: 0, b: 0 };
}

/** As it is written, from 0 to 255, which is close enough to what the eye makes of it for a color to be moved a part of the way. */
function brightnessOf({ r, g, b }: Rgb): number {
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** How far a color is from the grey of its brightness, in levels. */
function colorfulness({ r, g, b }: Rgb, brightness: number): number {
	// Not Math.hypot, which takes several times as long. This is asked for every pixel of the small sheet.
	return Math.sqrt((r - brightness) ** 2 + (g - brightness) ** 2 + (b - brightness) ** 2);
}

/**
 * Brings a color a part of the way to the one that lies behind it. On a pale ground
 * something dark gets as bright as that but keeps its color, so that hair leaves a breath
 * of red there and no grey smudge. What has less color than its ground, or is brighter,
 * takes on the color of that too. A white cloud would otherwise get grey on its way into
 * a blue sky, and a sunset brown in the night above it.
 */
export function towards(color: Rgb, ground: Rgb, share: number, into: Rgb = { r: 0, g: 0, b: 0 }): Rgb {
	const [own, behind] = [brightnessOf(color), brightnessOf(ground)];
	const behindColor = colorfulness(ground, behind);
	const paler = behindColor > 0 ? Math.max(0, 1 - colorfulness(color, own) / behindColor) : 0;
	const gives = Math.max(paler, smoothstep(0, BRIGHTER, own - behind));
	const move = (from: number, to: number): number => Math.min(255, Math.max(0, from + (behind - own + (to - behind - (from - own)) * gives) * share));
	// Each channel is read before it is written, so `into` may be the color itself.
	into.r = move(color.r, ground.r);
	into.g = move(color.g, ground.g);
	into.b = move(color.b, ground.b);
	return into;
}

/** Always the same grain, so that it does not flicker while something is dragged. */
let grainTile: HTMLCanvasElement | null = null;

/**
 * Grain that nobody sees. It hides the steps between one level of a channel and
 * the next, which would otherwise show as lines in gradients as wide as these.
 */
function grainFor(paint: CanvasRenderingContext2D): CanvasPattern | null {
	if (!grainTile) {
		const tile = sheet(GRAIN_TILE, GRAIN_TILE);
		const grain = tile.createImageData(GRAIN_TILE, GRAIN_TILE);
		let seed = 1;
		for (let at = 0; at < grain.data.length; at += 4) {
			seed = (seed * 48271) % 0x7fffffff;
			grain.data.fill(seed & 1024 ? 255 : 0, at, at + 3);
			grain.data[at + 3] = (seed >> 12) % (GRAIN + 1);
		}
		tile.putImageData(grain, 0, 0);
		grainTile = tile.canvas;
	}
	return paint.createPattern(grainTile, 'repeat');
}

/** The page as the picture gives it, before any glass. */
export function framePicture(image: HTMLImageElement, width: number, height: number, framing: Framing): HTMLCanvasElement {
	const paint = sheet(width, height);
	const page = { width: paint.canvas.width, height: paint.canvas.height };
	const placed = placePicture(sizeOf(image), page, framing);
	const box = openSides(placed, page).length > 0 ? inWholePixels(placed, page) : placed;
	const sides = openSides(box, page);
	const isDrawnOften = sides.length > 0 && box.width * box.height <= page.width * page.height * LARGEST_COPY;
	const picture = isDrawnOften ? copyOf(image, box) : image;
	const put = (on: CanvasRenderingContext2D): void => {
		on.imageSmoothingQuality = 'high';
		on.drawImage(picture, box.x, box.y, box.width, box.height);
	};
	const { fill, fillColor } = framing;
	const own = fill === 'color' && fillColor !== null ? hexToRgb(fillColor) : null;
	// A picture without a background of its own ends in nothing, and there is nothing to go on with.
	const background = sides.length > 0 ? backgroundOf(image) : null;
	paint.imageSmoothingQuality = 'high';
	// All of this lies under the picture too and not only beside it, because it shows through round corners and other holes.
	if (background && fill === 'extend') paint.drawImage(surroundingsOf(image, page, framing, sides, background), 0, 0, page.width, page.height);
	else {
		const [first, last = first] = own ? [own] : background ? sides.map((side) => background.colors[side]) : [];
		if (first && last) {
			// From the color above to the one below, where they are not the same.
			const ramp = paint.createLinearGradient(0, box.y, 0, box.y + box.height);
			ramp.addColorStop(0, rgbToHex(first));
			ramp.addColorStop(1, rgbToHex(last));
			paint.fillStyle = distance(first, last) < 1 ? rgbToHex(first) : ramp;
			paint.fillRect(0, 0, page.width, page.height);
		}
		if (background && fill === 'mirror') paint.drawImage(outOfFocus(smallGround(image, placed, page, sides, turnOver), [MIRROR_BLUR]).canvas, 0, 0, page.width, page.height);
	}
	const grain = background && fill !== 'color' ? grainFor(paint) : null;
	/** What is left for the picture alone. */
	const inner = { left: 0, right: page.width, top: 0, bottom: page.height };
	for (const side of background ? sides : []) {
		// A color of the user's own need not go with the picture. Then a soft edge between the two would look like a fault.
		const softness = own && background ? kinship(own, background.colors[side]) : 1;
		if (softness === 0) continue;
		const { at, away, length, room } = edgeOf(side, box, page);
		const longer = Math.max(page.width, page.height);
		const soft = softness * fadeLength(fill, page, length, room);
		const back = fill === 'extend' ? Math.min(SWAY * longer, soft * SWAY_SHARE) : 0;
		const whole = at - away * (soft + back);
		// In whole pixels, or a line would show where this part of the page meets the next.
		inner[side] = away < 0 ? Math.ceil(whole) : Math.floor(whole);
		const strip = (one: number, other: number): Box => {
			const [from, to] = one < other ? [one, other] : [other, one];
			return isUpright(side) ? { x: from, y: 0, width: to - from, height: page.height } : { x: 0, y: from, width: page.width, height: to - from };
		};
		if (grain) {
			const { x, y, width: across, height: down } = strip(inner[side], at + away * room);
			paint.fillStyle = grain;
			paint.fillRect(x, y, across, down);
		}
		const faded = strip(inner[side], at);
		const from = Math.min(inner[side], at);
		const edge = sheet(faded.width, faded.height);
		edge.translate(-faded.x, -faded.y);
		put(edge);
		edge.resetTransform();
		if (back > 0) fadeSwaying(edge, side, at - from, away < 0 ? 1 : -1, soft, back, longer);
		else fade(edge, side, at - from, whole - from);
		paint.drawImage(edge.canvas, faded.x, faded.y);
	}
	paint.beginPath();
	paint.rect(inner.left, inner.top, inner.right - inner.left, inner.bottom - inner.top);
	paint.clip();
	put(paint);
	return paint.canvas;
}
